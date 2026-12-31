module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // core-tests usa node:test (se ejecuta con `npm run test:core`)
  testPathIgnorePatterns: ['/node_modules/', '/core-tests/'],
  // En un PC lento o con antivirus un test de pantalla puede pasar de los 5 s por defecto; al caducar uno, los siguientes
  // fallan en cascada con "Can't access .root on unmounted test renderer".
  testTimeout: 60000,
};
