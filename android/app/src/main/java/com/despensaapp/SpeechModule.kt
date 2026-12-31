package com.despensaapp

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Dictado con el reconocimiento de voz de Android (el servicio que trae el móvil, normalmente el de Google).
 * Se llama desde JavaScript como NativeModules.DespensaSpeech y avisa con el evento "despensaSpeech":
 *   { type: "partial" | "result", text }, { type: "error", code }, { type: "end" }.
 * Toda la lógica de estados, permisos y mensajes está en JavaScript (src/core/voice.ts).
 */
class SpeechModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null

  override fun getName(): String = NAME

  @ReactMethod
  fun isAvailable(promise: Promise) {
    try {
      promise.resolve(SpeechRecognizer.isRecognitionAvailable(reactContext))
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun start(locale: String, promise: Promise) {
    main.post {
      try {
        destroyRecognizer()
        val r = SpeechRecognizer.createSpeechRecognizer(reactContext)
        r.setRecognitionListener(listenerFor(r))
        recognizer = r

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
          putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, reactContext.packageName)
          // Para enumerar varios alimentos hace falta poder hacer pausas sin que corte enseguida.
          putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L)
          putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
        }
        r.startListening(intent)
        promise.resolve(null)
      } catch (e: Exception) {
        promise.reject("E_SPEECH_START", e.message, e)
      }
    }
  }

  /** Deja de escuchar y entrega lo dicho hasta ahora. */
  @ReactMethod
  fun stop() {
    main.post { recognizer?.stopListening() }
  }

  /** Descarta el dictado en curso sin entregar nada. */
  @ReactMethod
  fun cancel() {
    main.post { destroyRecognizer() }
  }

  // Los eventos los escucha NativeEventEmitter, que exige estos dos métodos.
  @ReactMethod fun addListener(eventName: String) {}

  @ReactMethod fun removeListeners(count: Int) {}

  override fun invalidate() {
    main.post { destroyRecognizer() }
    super.invalidate()
  }

  private fun destroyRecognizer() {
    val r = recognizer ?: return
    recognizer = null // los avisos tardíos de este reconocedor ya no se reenvían
    try {
      r.cancel()
      r.destroy()
    } catch (_: Exception) {}
  }

  private fun listenerFor(owner: SpeechRecognizer) =
      object : RecognitionListener {
        private fun alive() = recognizer === owner

        override fun onReadyForSpeech(params: Bundle?) {}

        override fun onBeginningOfSpeech() {}

        override fun onRmsChanged(rmsdB: Float) {}

        override fun onBufferReceived(buffer: ByteArray?) {}

        override fun onEvent(eventType: Int, params: Bundle?) {}

        override fun onEndOfSpeech() {
          if (alive()) emit("end", null, null)
        }

        override fun onPartialResults(partialResults: Bundle?) {
          if (!alive()) return
          val text = firstResult(partialResults) ?: return
          emit("partial", text, null)
        }

        override fun onResults(results: Bundle?) {
          if (!alive()) return
          emit("result", firstResult(results) ?: "", null)
          destroyRecognizer()
        }

        override fun onError(error: Int) {
          if (!alive()) return
          emit("error", null, errorCode(error))
          destroyRecognizer()
        }
      }

  private fun firstResult(bundle: Bundle?): String? =
      bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

  private fun errorCode(error: Int): String =
      when (error) {
        SpeechRecognizer.ERROR_NO_MATCH -> "no_match"
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "silence"
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
        SpeechRecognizer.ERROR_NETWORK,
        SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
        SpeechRecognizer.ERROR_SERVER -> "network"
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
        else -> errorCodeExtra(error)
      }

  // Códigos añadidos en Android 12 y 13 (TOO_MANY_REQUESTS 10, SERVER_DISCONNECTED 11, LANGUAGE_NOT_SUPPORTED 12, LANGUAGE_UNAVAILABLE 13).
  private fun errorCodeExtra(error: Int): String =
      when (error) {
        10 -> "busy"
        11 -> "network"
        12, 13 -> "language"
        else -> "other"
      }

  private fun emit(type: String, text: String?, code: String?) {
    if (!reactContext.hasActiveReactInstance()) return
    val map = Arguments.createMap()
    map.putString("type", type)
    if (text != null) map.putString("text", text)
    if (code != null) map.putString("code", code)
    reactContext.emitDeviceEvent(EVENT, map)
  }

  companion object {
    const val NAME = "DespensaSpeech"
    const val EVENT = "despensaSpeech"
  }
}
