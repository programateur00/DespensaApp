# DespensaApp

App de despensa y macros (Fase 1). React Native CLI puro, **sin Expo**, compilación local con Android Studio.
Une las dos versiones anteriores: las pestañas **Despensa** y **Ticket** del esqueleto original y el
**escáner de códigos de barras con OpenFoodFacts** de la versión nueva.

## Qué hace

**Catálogo**: dentro de la pestaña Despensa hay un interruptor **Despensa | Catálogo** (y el botón Ajustes). El catálogo es todo lo que has escaneado, con sus macros,
y es lo que usa Comer para contar. Con «Solo escanear» (sin despensa) el catálogo vuelve a ser la pestaña Productos.

**Comer**: arriba hay una barra fija con los kcal y P/G/H de hoy, que no se va al bajar; mientras analizas muestra «+ N kcal por registrar», y al pulsar Registrar pasan a «Hoy». Más abajo siguen la etiqueta nutricional del día y el diario con el total.

**Flujo con un ticket**: en Ticket, «Añadir a la despensa» crea las líneas sin macros y pide **escanear los productos**
(botón «Escanear los productos (N)»). La Despensa muestra cuántos siguen sin macros, con un botón Escanear.

**Pestaña Escanear**: todo lo que escaneas **se guarda solo en el catálogo**. Aparte, «Añadir a la despensa» lleva los productos a la despensa:
cada uno se **enlaza con su línea del ticket** («PACK LLET SEMI» ← «Leche semidesnatada Hacendado»), conserva su cantidad y gana los macros, sin duplicarse.
Si encaja con varias líneas, sale «Elegir línea del ticket (N)»; si no encaja con ninguna, se añade como producto nuevo (también se puede forzar).
- La lista de escaneados es un **cajón con tres posiciones**: *compacto* (la cámara ocupa casi todo; ves el último producto, el contador y «Añadir a la despensa»), *medio* (lista y cámara a la vez, con el campo de código, el aviso de líneas sin macros y los botones fijos abajo) y *completo* (pantalla entera, cámara en pausa).
  Se arrastra desde el asa con un muelle suave (un gesto rápido salta a la siguiente posición) o se recorre con el botón del asa (compacto → medio → completo → compacto). Mientras fotografías una tabla, el cajón se esconde para dejarte toda la cámara.
- Las hojas (ficha, ajustes, cantidad…) suben con un muelle y el fondo se oscurece con un fundido; se cierran tocando fuera o arrastrando el asa hacia abajo. Los desplegables y las listas animan al abrirse, añadir o quitar filas.

En la lista de Escanear, toca un producto y **Ver y editar ficha**. Si OpenFoodFacts no trae nombre, la app usa el genérico, la categoría o la marca.

**Líquidos y sólidos**: la app deduce si algo se mide en ml o en g (por el envase, la categoría de OpenFoodFacts y el nombre: leche, aceite, agua, bebidas…).
Si se equivoca, se cambia en la ficha (Sólido / Líquido) y desde ahí todo sale en ml o en g.

**Pestaña Ticket**: un ticket de ejemplo inventado (`src/data/mockTicket.ts`). **Añadir a la despensa** (no duplica si se
repite), **Quitar este ticket de la despensa** (con Deshacer; no toca lo escaneado) y **Descartar ticket** (no vuelve a salir).

## Compilar el APK

Android Studio: abre la carpeta `android`, variante **release** (Build → Select Build Variant), **Build → Build APK(s)**.
El APK queda en `android\app\build\outputs\apk\release\app-release.apk` y lleva el JavaScript dentro (no necesita Metro).

O por línea de comandos: `cd android && .\gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`.
`deploy.ps1` hace lo mismo y lo publica como GitHub Release.

Antes de publicar, cambia el contacto en `src/config.ts` (`OFF_USER_AGENT`): OpenFoodFacts pide un User-Agent identificable.

## Tests

```bash
npm test             # lógica (246, node:test) + pantallas (134, Jest)
npm run typecheck
```

## Estructura

```
App.tsx                          pestañas: Despensa (con interruptor Despensa|Catálogo) y Ticket solo con despensa; Comer, Escanear, y Productos solo sin despensa
src/screens/                     ScanScreen, LineScanSheet (escanear una línea de Comer), ProductosScreen, DespensaScreen, TicketReceivedScreen, ComerScreen
src/ui/                          kit (etiqueta nutricional, ticket, botones…), text (tipografías), icons, ProductSheet (ficha), SettingsSheet (ajustes), ConfirmLabelCard, ProductCard, CrashGuard, theme
src/core/                        lógica sin React Native (probada con tests)
  openfoodfacts.ts               cliente de OpenFoodFacts
  nutritionLabelParser.ts        texto OCR de una tabla → valores nutricionales
  labelReader.ts                 OCR del móvil + respaldo con modelo de visión
  resolver.ts                    caché local → OpenFoodFacts → pedir foto de la tabla
  scanSession.ts                 escaneo continuo (duplicados, deshacer, quitar, reintentar)
  pantry.ts                      despensa persistente (productos escaneados + líneas de ticket)
  dismissed.ts                   ids descartados (tickets)
  basis.ts                       ¿líquido o sólido? (ml o g)
  aisle.ts                       pasillo del súper de cada producto (es/ca/en), para agrupar y colorear
  themeMode.ts                   modo de color elegido (Auto, Claro, Oscuro)
  settings.ts                    ajustes que se recuerdan (tema, con/sin despensa)
  foodText.ts                    frase → comidas con cantidad ("100 g de yogur", "dos huevos")
  foodMatch.ts                   comida → despensa/escaneados, macros y descuento de stock
  foodLog.ts                     diario de lo comido, con totales por día
  voice.ts                       dictado: estados, permisos, errores y cómo se junta lo dicho con lo escrito
  lineScan.ts                    escanear un producto para una línea de Comer (sin repetidos)
src/services/ticketToPantry.ts   ticket → líneas de despensa
src/data/mockTicket.ts           ticket de ejemplo
src/storage.ts, src/ocr.ts       AsyncStorage y ML Kit
src/voice.ts                     enlace con el módulo nativo de dictado
android/.../SpeechModule.kt      dictado con el SpeechRecognizer de Android (módulo propio, sin librerías)
backend/anthropicModelCall.ts    respaldo opcional con IA (solo para un backend)
```

## Diseño

Idea: **pasillos de súper**. Papel de ticket, tinta azul marino y un rotulador amarillo para lo importante.

- La pieza central es la **etiqueta nutricional** (`LabelTable` en `src/ui/kit.tsx`): el resumen del día y la ficha de cada
  producto se leen igual, y en la ficha los valores se editan tocándolos.
- El **diario** y el **ticket** son recibos con bordes en pico y líneas de puntos.
- Cada producto cae en un **pasillo** (`src/core/aisle.ts`) con su color; la despensa se agrupa por pasillos y se puede
  corregir el pasillo en la ficha.
- Tipografías: Barlow Condensed (títulos y cifras) y Barlow (texto), en `android/app/src/main/assets/fonts/`.
  Se eligen por nombre de archivo, así que `src/ui/text.tsx` traduce familia + peso al archivo; hay que usar siempre
  `Text` y `TextInput` de ese archivo y no los de `react-native`. No hace falta ningún módulo nativo.
- Colores y medidas en `src/ui/theme.ts`.
- **Modo oscuro:** por defecto sigue al sistema; se cambia en Productos → Ajustes → Tema (Auto, Claro, Oscuro) y se
  recuerda. Las dos paletas están en `theme.ts`; las hojas de estilo se crean con `themed(() => StyleSheet.create({...}))`
  (no con `StyleSheet.create` a secas) para que se recalculen al cambiar de modo. Los colores de los pasillos también
  tienen versión oscura (`setAisleScheme` en `aisle.ts`). Hay tests de contraste para las dos paletas.

## Dictado de voz

Es un módulo nativo propio (`SpeechModule.kt` + `SpeechPackage.kt`, registrado en `MainApplication.kt`) sobre el `SpeechRecognizer` de
Android. Se eligió así porque la librería de voz más usada de npm (`@react-native-voice/voice`) lleva años sin actualizarse y usa
`jcenter()` y las librerías de soporte antiguas, que no compilan con esta versión de Gradle. Necesita el permiso `RECORD_AUDIO` y el
bloque `<queries>` del manifiesto (sin él, Android 11+ no deja ver el servicio de reconocimiento). Usa el servicio que traiga el móvil
(normalmente el de Google): sin él no hay dictado y la app lo detecta y se queda con el teclado. Las comprobaciones de estados,
permisos y errores están probadas con un módulo simulado; el dictado real solo se puede probar en un móvil.

## Cámara y lector de códigos

- En Android el lector es ML Kit (`react-native-vision-camera-barcode-scanner`). El lector que trae Vision Camera por
  defecto (`useObjectOutput`) es solo de iOS y en Android lanza un error: no usarlo.
- El permiso `VIBRATE` del manifiesto es imprescindible: sin él, `Vibration.vibrate` cierra la app al leer el primer código.
- Si Vision Camera falla, el error sale en pantalla con el botón *Reintentar cámara*.

## Fruta, verdura y otros frescos

`src/core/genericFoods.ts` lleva unos 75 alimentos sin código de barras (fruta, verdura, frutos secos, huevos, pechuga de pollo y pavo,
salmón, merluza, aceite de oliva) con valores medios en crudo por 100 g (BEDCA/USDA) y el peso de una unidad ("una manzana" = 170 g).
Una línea del ticket como `PIMENTÓ VERMELL` o `PLÀTAN` se reconoce sola (catalán incluido) y descuenta de su stock en kg o unidades.
Lo escaneado o de tu despensa manda sobre la tabla, salvo que digas justo el nombre del alimento ("manzana" ≠ "zumo de manzana").
Cocinado o crudo: carnes, pescado, arroz, pasta y legumbres se cuentan **cocinados por defecto** (se pesa el tupper ya hecho);
con «crudo» o «seco» se usa el valor en crudo. El stock se descuenta convertido a crudo con un factor medio de cocción (arroz ×2,5,
pasta ×2,2, legumbres ×2,3–2,4, pollo y pavo ×0,75). También se convierte la tabla del envase que escanees si es de producto crudo o seco
(arroz, pasta, legumbres, pollo fresco…); los productos ya elaborados (bolsas de arroz hecho, lonchas, empanados) no.

## Cómo se prueba que cuenta bien

`core-tests/scenarios.test.ts` simula un día entero con un ticket de ejemplo (líneas en catalán): desayuno, comida,
huevos por unidades, stock restante, modo sin despensa y una rejilla de >500 combinaciones que no puede dar NaN ni negativos.
Los números esperados están calculados a mano. `lexicon.ts` traduce catalán→español para que "leche" case con "LLET" del ticket.
`nutritionLabelParser.test.ts` incluye 8 textos tipo OCR (ES, CA, EN, dos columnas, erratas).

## Qué está verificado y qué no

Verificado aquí: tipos, lint, 380 tests y que Metro empaqueta el JavaScript de Android.

**No verificado** (no había Android SDK ni móvil en el entorno de desarrollo): la compilación con Gradle, que las fuentes se vean igual en el móvil que en las capturas de prueba (hechas con un navegador), la cámara real y la
lectura de códigos, ML Kit con fotos reales de envases y la API real de OpenFoodFacts (solo probada con respuestas simuladas).
Si algo falla, copia el error de pantalla o el log (`npx react-native log-android`).

Pendiente: ticket real por "Compartir" desde
Lidl Plus, registro de comida por voz, caducidades y recetas.

iOS: incluye el texto del permiso de cámara, pero no se ha probado (requiere Mac, `pod install` y Xcode).
