// Fake sensor data. Usage:  node simulator.js dry | damp | mouldy
const mode = process.argv[2] || 'dry';
const URL = 'http://localhost:3000/api';
const post = (p, b) => fetch(URL + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
const rnd = (a, b) => a + Math.random() * (b - a);
const BASE_S = 1200, BASE_R = 1180;

(async () => {
  await post('/baseline/set', { gas_stack_base: BASE_S, gas_ref_base: BASE_R });
  console.log(`Simulating "${mode}" ... Ctrl+C to stop`);
  let i = 0, fan = 0;
  setInterval(async () => {
    i++;
    let t, h, s = BASE_S * rnd(0.98, 1.03), r = BASE_R * rnd(0.98, 1.03);
    if (mode === 'dry') { t = rnd(22, 24); h = rnd(55, 62); }
    else if (mode === 'damp') { t = rnd(26, 28); h = rnd(66, 69); }
    else { const k = Math.min(i / 15, 1); t = 24 + k * 6 + rnd(-.3, .3); h = 62 + k * 12 + rnd(-.5, .5); s = BASE_S * (1 + k * 0.9) ; }
    if (!fan && t > 28) fan = 1; if (fan && t < 26) fan = 0;
    const out = await post('/readings', { temperature: +t.toFixed(1), humidity: +h.toFixed(1), gas_stack: Math.round(s), gas_ref: Math.round(r), fan_state: fan });
    console.log(`T=${t.toFixed(1)} H=${h.toFixed(1)} gas=${Math.round(s)} fan=${fan} -> ${out.risk}`);
  }, 2000);
})();
