// Quick check that the Expo dependency tree is intact.
const pkgs = ['expo', 'react-native', 'react', '@expo/cli', 'expo-status-bar'];
let bad = 0;
for (const p of pkgs) {
  try {
    const v = require(p + '/package.json').version;
    console.log('OK  ', p, v);
  } catch (e) {
    bad++;
    console.log('FAIL', p, e.code || e.message);
  }
}
console.log(bad === 0 ? 'INSTALL_OK' : 'INSTALL_INCOMPLETE');
process.exit(bad === 0 ? 0 : 1);
