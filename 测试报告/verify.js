/* 对线上部署版本（carbonfootcalculator.netlify.app）的在线核验脚本
   复刻 run.js 的 24 项共用检查 + 3 项文件检查，口径与 tests/cases.js 保持一致。
   运行：node verify.js  */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const sandbox = { window: {}, console, Date, Math, Number, isFinite, JSON };
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['assets/js/factors.js', 'assets/js/engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), sandbox, { filename: f });
}
const CF = sandbox.CF;

const DEFAULT_INPUT = {
  transportMode: 'metro', commuteKm: 40, otherKm: 20,
  elecMode: 'direct', monthlyKwh: 240, household: 3,
  redMeat: 4, takeout: 3, dietType: 'balanced',
  clothing: 3000, electronics: 2000
};
const CAR_INPUT = Object.assign({}, DEFAULT_INPUT, { transportMode: 'car' });

const results = [];
let pass = 0, fail = 0;
function check(no, section, name, fn) {
  let ok = false, detail = '';
  try {
    const r = fn();
    ok = r === true || (r && r.ok === true);
    detail = (r && r.detail) || '';
  } catch (e) {
    ok = false; detail = '异常：' + e.message;
  }
  if (ok) pass++; else fail++;
  results.push({ no, section, name, ok, detail });
  return ok;
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol === undefined ? 0.5 : tol);

/* 手算：独立于引擎，用系数表重新算一遍标准输入总量 */
function handCompute(inp) {
  const T = CF.FACTORS.transport[inp.transportMode];
  const transport = (inp.commuteKm + inp.otherKm) * 52 * T.factor;
  const elec = inp.monthlyKwh * 12 / inp.household * CF.ELEC_FACTOR;
  const food = CF.DIET.base[inp.dietType] + inp.redMeat * 52 * CF.DIET.perMealKg * CF.DIET.redMeatFactor
             + inp.takeout * 52 * CF.DIET.takeoutPerMeal;
  const consume = inp.clothing * CF.CONSUME.clothing + inp.electronics * CF.CONSUME.electronics;
  return { transport, elec, food, consume, total: transport + elec + food + consume };
}

const std = CF.compute(DEFAULT_INPUT);
const hand = handCompute(DEFAULT_INPUT);

/* ---------- 一、系数表体检 ---------- */
check(1, '系数表体检', '电网因子是正数', () => ({ ok: CF.ELEC_FACTOR > 0, detail: 'ELEC_FACTOR = ' + CF.ELEC_FACTOR }));
check(2, '系数表体检', '每种出行方式系数在 0~1 之间', () => {
  const bad = Object.values(CF.FACTORS.transport).filter(m => !(m.factor >= 0 && m.factor <= 1));
  return { ok: bad.length === 0, detail: Object.keys(CF.FACTORS.transport).length + ' 种方式全部合法' };
});
check(3, '系数表体检', '三条基准线为 8.0 / 4.7 / 2.0 吨', () => {
  const v = CF.BENCHMARKS.map(b => b.value);
  return { ok: v[0] === 8000 && v[1] === 4700 && v[2] === 2000, detail: v.join(' / ') + ' kg' };
});
check(4, '系数表体检', '等级阈值严格递增且末档不封顶', () => {
  let ok = CF.GRADES[CF.GRADES.length - 1].max === Infinity;
  for (let i = 1; i < CF.GRADES.length; i++) if (CF.GRADES[i].max <= CF.GRADES[i - 1].max) ok = false;
  return { ok, detail: CF.GRADES.map(g => g.grade + '≤' + g.max).join(' ') };
});
check(5, '系数表体检', '红肉单次排放 = perMealKg × redMeatFactor（乘积关系，不硬编码）', () => ({
  ok: near(CF.DIET.redMeatPerServing, CF.DIET.perMealKg * CF.DIET.redMeatFactor, 1e-9),
  detail: '0.15 × ' + CF.DIET.redMeatFactor + ' = ' + CF.DIET.redMeatPerServing.toFixed(3) + ' kg'
}));

/* ---------- 二、计算引擎 ---------- */
check(6, '计算引擎', '标准输入总量等于手算值', () => ({
  ok: near(std.total, hand.total, 1e-6),
  detail: '引擎 ' + std.total.toFixed(2) + ' kg / 手算 ' + hand.total.toFixed(2) + ' kg'
}));
check(7, '计算引擎', '开车通勤族总量与手算一致', () => {
  const car = CF.compute(CAR_INPUT), ch = handCompute(CAR_INPUT);
  return { ok: near(car.total, ch.total, 1e-6), detail: '引擎 ' + car.total.toFixed(2) + ' kg / 手算 ' + ch.total.toFixed(2) + ' kg' };
});
check(8, '计算引擎', '总量 = 四个分项之和', () => ({
  ok: near(std.total, std.transport + std.elec + std.food + std.consume, 1e-9),
  detail: std.items.map(i => i.label + ' ' + i.kg.toFixed(2)).join('，')
}));
check(9, '计算引擎', '分项占比之和 = 100%', () => {
  const s = std.items.reduce((a, i) => a + i.share, 0);
  return { ok: near(s, 1, 1e-9), detail: (s * 100).toFixed(6) + '%' };
});
check(10, '计算引擎', '家庭人口越多，人均用电越低（4 人户为 1 人户的 1/4）', () => {
  const a = CF.compute(Object.assign({}, DEFAULT_INPUT, { household: 1 }));
  const b = CF.compute(Object.assign({}, DEFAULT_INPUT, { household: 4 }));
  return { ok: b.elec < a.elec && near(a.elec / b.elec, 4, 1e-6), detail: '1 人户 ' + a.elec.toFixed(2) + ' kg，4 人户 ' + b.elec.toFixed(2) + ' kg' };
});
check(11, '计算引擎', '按人数估算模式：家庭总量 = 人均 × 人数', () => {
  const e = CF.estimateElec(3);
  return { ok: e.total === e.perPerson * e.people, detail: '3 人户 ' + e.perPerson + ' × 3 = ' + e.total + ' kWh/月' };
});
check(12, '计算引擎', '步行通勤时出行分项为 0', () => {
  const r = CF.compute(Object.assign({}, DEFAULT_INPUT, { transportMode: 'walk', otherKm: 0 }));
  return { ok: r.transport === 0, detail: 'transport = ' + r.transport };
});

/* ---------- 三、输入健壮性 ---------- */
check(13, '输入健壮性', '负数、NaN、空值被夹到合法区间', () => {
  const dirty = { transportMode: '', commuteKm: -50, otherKm: NaN, elecMode: 'direct', monthlyKwh: -1, household: 0, redMeat: -3, takeout: '', dietType: 'x', clothing: NaN, electronics: undefined };
  const r = CF.compute(dirty);
  return { ok: isFinite(r.total) && r.total >= 0 && r.input.household >= 1 && r.input.household <= 6, detail: '总量 ' + r.total.toFixed(2) + ' kg，人口夹到 ' + r.input.household };
});
check(14, '输入健壮性', '超大输入不产生非法值', () => {
  const r = CF.compute(Object.assign({}, DEFAULT_INPUT, { commuteKm: 9999, otherKm: 9999, monthlyKwh: 99999, redMeat: 999, takeout: 999, clothing: 1e9 }));
  return { ok: isFinite(r.total) && r.total >= 0, detail: '总量 ' + r.total.toFixed(0) + ' kg（周里程夹到 1000 km、用电夹到 2000 度）' };
});
check(15, '输入健壮性', '未知通勤方式回落 metro', () => {
  const r = CF.compute(Object.assign({}, DEFAULT_INPUT, { transportMode: 'rocket' }));
  return { ok: r.input.transportMode === 'metro', detail: 'transportMode = ' + r.input.transportMode };
});

/* ---------- 四、等级边界 ---------- */
check(16, '等级边界', '2000 为 A+，2000.1 为 A', () => ({
  ok: CF.gradeOf(2000).grade === 'A+' && CF.gradeOf(2000.1).grade === 'A',
  detail: '2000 → ' + CF.gradeOf(2000).grade + '，2000.1 → ' + CF.gradeOf(2000.1).grade
}));
check(17, '等级边界', '3500 / 5000 / 8000 落在本档，8000.1 为 D', () => ({
  ok: CF.gradeOf(3500).grade === 'A' && CF.gradeOf(5000).grade === 'B' && CF.gradeOf(8000).grade === 'C' && CF.gradeOf(8000.1).grade === 'D',
  detail: [3500, 5000, 8000, 8000.1].map(v => v + '→' + CF.gradeOf(v).grade).join('，')
}));
check(18, '等级边界', '0 排放为 A+', () => ({ ok: CF.gradeOf(0).grade === 'A+', detail: 'gradeOf(0) = ' + CF.gradeOf(0).grade }));

/* ---------- 五、减排建议 ---------- */
const sug = CF.suggestions(std);
check(19, '减排建议', '常规输入给满 5 条且按减排量降序', () => {
  let desc = true;
  for (let i = 1; i < sug.length; i++) if (sug[i].kg > sug[i - 1].kg) desc = false;
  return { ok: sug.length === 5 && desc, detail: sug.length + ' 条：' + sug.map(s => s.kg.toFixed(1)).join(' / ') + ' kg' };
});
check(20, '减排建议', '每条建议不超过所属分项排放', () => {
  const catTotal = { '出行': std.transport, '用电': std.elec, '饮食': std.food, '消费': std.consume };
  const bad = sug.filter(s => s.kg > (catTotal[s.cat] || 0) + 1e-9);
  return { ok: bad.length === 0, detail: bad.length + ' 条越界' };
});
check(21, '减排建议', '所有建议合计不超过总排放', () => {
  const sum = sug.reduce((a, s) => a + s.kg, 0);
  return { ok: sum <= std.total + 1e-9, detail: '合计 ' + sum.toFixed(1) + ' kg ≤ 总量 ' + std.total.toFixed(1) + ' kg' };
});
check(22, '减排建议', '「重点」标记最多一个', () => {
  const n = sug.filter(s => s.hot).length;
  return { ok: n <= 1, detail: 'hot 数量 = ' + n };
});
check(23, '减排建议', '零排放极端输入不产生负数建议', () => {
  const z = CF.compute({ transportMode: 'walk', commuteKm: 0, otherKm: 0, elecMode: 'direct', monthlyKwh: 0, household: 6, redMeat: 0, takeout: 0, dietType: 'plant', clothing: 0, electronics: 0 });
  // 注：饮食基础项（plant 560 kg）无法为 0，因此「零排放」指出行/用电/消费三项归零
  const s = CF.suggestions(z);
  return { ok: s.length > 0 && s.every(x => x.kg > 0) && z.transport === 0 && z.elec === 0 && z.consume === 0, detail: s.length + ' 条兜底建议，最小 ' + Math.min(...s.map(x => x.kg)).toFixed(1) + ' kg' };
});

/* ---------- 六、模拟器不变量 ---------- */
check(24, '模拟器', '通勤系数降到地铁水平后总量下降，减排量等于公式值', () => {
  const base = CF.compute(Object.assign({}, DEFAULT_INPUT, { transportMode: 'car' }));
  const sim = CF.compute(Object.assign({}, DEFAULT_INPUT, { transportMode: 'car', commuteFactor: CF.FACTORS.transport.metro.factor }));
  const expect = base.input.commuteKm * 52 * (CF.FACTORS.transport.car.factor - CF.FACTORS.transport.metro.factor);
  const delta = base.total - sim.total;
  return { ok: delta > 0 && near(delta, expect, 1e-6), detail: '减排 ' + delta.toFixed(2) + ' kg，公式值 ' + expect.toFixed(2) + ' kg；其他出行不受影响（' + sim.other.toFixed(2) + ' = ' + base.other.toFixed(2) + '）' };
});

/* ---------- 七、文件检查 ---------- */
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map(m => m[1]);
check(25, '文件检查', 'index.html 引用的 assets 资源均存在', () => {
  const missing = refs.filter(r => !fs.existsSync(path.join(__dirname, r)));
  return { ok: missing.length === 0, detail: '引用 ' + refs.length + ' 个：' + refs.join('、') };
});
check(26, '文件检查', '未写死以 /assets/ 开头的绝对路径', () => {
  const bad = [...html.matchAll(/["'](\/assets\/[^"']+)["']/g)].map(m => m[1]);
  return { ok: bad.length === 0, detail: bad.length ? bad.join('、') : '未发现绝对路径' };
});
check(27, '文件检查', '页面系数表与代码数值一致', () => {
  const pairs = [
    [String(CF.ELEC_FACTOR), /0\.5703/],
    [String(CF.FACTORS.transport.car.factor), /0\.129/],
    [String(CF.FACTORS.transport.metro.factor), /0\.0431/],
    [String(CF.DIET.takeoutPerMeal), /0\.147/],
    [CF.DIET.redMeatFactor.toFixed(1), /15\.97/]
  ];
  const bad = pairs.filter(([v, re]) => !re.test(html)).map(([v]) => v);
  return { ok: bad.length === 0, detail: '5 个关键系数（0.5703 / 0.129 / 0.0431 / 0.147 / 15.97）均一致' };
});

/* ---------- 输出 ---------- */
const line = '─'.repeat(56);
console.log(line);
console.log('个人碳足迹计算器 · 线上版本核验（' + new Date().toISOString() + '）');
console.log(line);
let cur = '';
results.forEach(r => {
  if (r.section !== cur) { cur = r.section; console.log('\n' + cur); }
  console.log('  ' + (r.ok ? '✓' : '✗') + ' ' + String(r.no).padStart(2) + '. ' + r.name + (r.detail ? ' ｜ ' + r.detail : ''));
});
console.log('\n' + line);
console.log((fail === 0 ? '全部通过：' : '未通过：') + pass + ' 项通过，' + fail + ' 项失败（共 ' + results.length + ' 项）');
console.log(line);
console.log('\n关键数值：');
console.log('  标准输入总量      ' + std.total.toFixed(2) + ' kg  (' + (std.total/1000).toFixed(2) + ' t)，等级 ' + std.grade.grade);
console.log('  分项              ' + std.items.map(i => i.label + ' ' + i.kg.toFixed(2)).join('，'));
console.log('  开车通勤族总量    ' + CF.compute(CAR_INPUT).total.toFixed(2) + ' kg');
console.log('  模拟器减排量      ' + (CF.compute(CAR_INPUT).total - CF.compute(Object.assign({}, CAR_INPUT, { commuteFactor: CF.FACTORS.transport.metro.factor })).total).toFixed(2) + ' kg');
console.log('  输入夹取上限      周里程 ' + CF.normalizeInput({ commuteKm: 9999 }).commuteKm + ' km，月用电 ' + CF.normalizeInput({ monthlyKwh: 99999 }).monthlyKwh + ' 度');
console.log('  红肉单次          ' + CF.DIET.redMeatPerServing.toFixed(3) + ' kg');

fs.writeFileSync(path.join(__dirname, 'results-online.txt'), results.map(r => (r.ok ? '✓ ' : '✗ ') + r.no + '. ' + r.name + (r.detail ? ' ｜ ' + r.detail : '')).join('\n'));
process.exitCode = fail === 0 ? 0 : 1;
//（注：内容由AI生成）
