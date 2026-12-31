import { resolveFont } from '../src/ui/text';

describe('tipografías', () => {
  test('el cuerpo usa Barlow según el peso y nunca mezcla fontWeight con fontFamily', () => {
    expect(resolveFont({ fontWeight: '700' })).toEqual({ fontFamily: 'Barlow_700Bold' });
    expect(resolveFont({ fontSize: 14 })).toEqual({ fontSize: 14, fontFamily: 'Barlow_500Medium' });
    expect(resolveFont({ fontWeight: '400' }).fontFamily).toBe('Barlow_400Regular');
    expect(resolveFont({ fontWeight: '800' }).fontFamily).toBe('Barlow_700Bold');
  });

  test('"display" usa Barlow Condensed y el peso más cercano disponible', () => {
    expect(resolveFont({ fontFamily: 'display', fontWeight: '800' }).fontFamily).toBe('BarlowCondensed_800ExtraBold');
    expect(resolveFont({ fontFamily: 'display', fontWeight: '700' }).fontFamily).toBe('BarlowCondensed_700Bold');
    expect(resolveFont({ fontFamily: 'display', fontWeight: '500' }).fontFamily).toBe('BarlowCondensed_600SemiBold');
    expect(resolveFont({ fontFamily: 'display' }).fontFamily).toBe('BarlowCondensed_700Bold');
  });

  test('una fuente concreta se deja como está', () => {
    expect(resolveFont({ fontFamily: 'monospace', fontWeight: '700' }).fontFamily).toBe('monospace');
  });

  test('los archivos de fuente existen en los assets de Android', () => {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'fonts');
    for (const f of [
      'BarlowCondensed_600SemiBold', 'BarlowCondensed_700Bold', 'BarlowCondensed_800ExtraBold',
      'Barlow_400Regular', 'Barlow_500Medium', 'Barlow_600SemiBold', 'Barlow_700Bold',
    ]) expect(fs.existsSync(path.join(dir, `${f}.ttf`))).toBe(true);
  });
});
