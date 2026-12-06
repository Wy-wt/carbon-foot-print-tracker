/* =========================================================
   charts.js · 图表
   ---------------------------------------------------------
   优先用 ECharts（CDN，带多个源），拿不到就退化成
   原生 SVG / HTML 图形，保证断网也能正常演示。
   ========================================================= */
window.CF = window.CF || {};

(function (CF) {
  'use strict';

  var CDN_LIST = [
    'https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js',
    'https://unpkg.com/echarts@5.5.0/dist/echarts.min.js',
    'https://cdn.staticfile.org/echarts/5.5.0/echarts.min.js',
    'https://lib.baomitu.com/echarts/5.5.0/echarts.min.js'
  ];

  var libPromise = null;
  var instances = [];

  function hasLib() {
    return typeof window.echarts !== 'undefined' && window.echarts && typeof window.echarts.init === 'function';
  }

  function ensureLib() {
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve) {
      if (hasLib()) { resolve(true); return; }

      var index = 0;

      function tryNext() {
        if (index >= CDN_LIST.length) { resolve(false); return; }
        var url = CDN_LIST[index++];
        var script = document.createElement('script');
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          if (script.parentNode) script.parentNode.removeChild(script);
          tryNext();
        }, 7000);

        script.src = url;
        script.async = true;
        script.onload = function () {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (hasLib()) resolve(true);
          else tryNext();
        };
        script.onerror = function () {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          tryNext();
        };
        document.head.appendChild(script);
      }

      tryNext();
    });
    return libPromise;
  }

  /* 清空容器，并回收旧的 ECharts 实例 */
  function clear(el) {
    if (!el) return;
    if (el.__chart) {
      try { el.__chart.dispose(); } catch (e) { /* ignore */ }
      el.__chart = null;
      instances = instances.filter(function (c) { return c.el !== el; });
    }
    el.innerHTML = '';
  }

  function mount(el, option) {
    clear(el);
    var chart = window.echarts.init(el, null, { renderer: 'canvas' });
    chart.setOption(option);
    el.__chart = chart;
    instances.push({ el: el, chart: chart });
    return chart;
  }

  /* ---------------- 环形图：分项占比 ---------------- */
  function donut(el, items, total) {
    if (!el) return;
    clear(el);

    var data = items.filter(function (it) { return it.kg > 0; });

    if (hasLib()) {
      mount(el, {
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'item',
          confine: true,
          backgroundColor: 'rgba(12,43,31,.94)',
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: '#f8fafc', fontSize: 12 },
          formatter: function (p) {
            var pct = Number(p.percent || 0).toFixed(1);
            return p.marker + ' ' + p.name + '<br/><b>' + CF.fmt(p.value) + '</b> kg CO₂e · ' + pct + '%';
          }
        },
        series: [{
          type: 'pie',
          radius: ['62%', '86%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          minAngle: 3,
          itemStyle: { borderColor: '#fff', borderWidth: 3, borderRadius: 6 },
          label: { show: true, position: 'inside', color: '#fff', fontSize: 11, fontWeight: 700, formatter: function (p) { return p.percent >= 8 ? p.percent.toFixed(0) + '%' : ''; } },
          labelLine: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 5,
            itemStyle: { shadowBlur: 16, shadowColor: 'rgba(15,23,42,.22)' }
          },
          data: data.map(function (it) {
            return { name: it.label, value: Math.round(it.kg), itemStyle: { color: it.color } };
          })
        }]
      });
      return;
    }

    /* --- 兜底：原生 SVG 环形图 --- */
    var R = 72, C = 2 * Math.PI * R;
    var offset = 0;
    var svg = '<svg class="fb-donut" viewBox="0 0 200 200" role="img" aria-label="分项占比环形图">' +
      '<circle cx="100" cy="100" r="' + R + '" fill="none" stroke="#e3ece6" stroke-width="30"/>';
    data.forEach(function (it) {
      var share = total > 0 ? it.kg / total : 0;
      var len = Math.max(0, share * C - 2);
      svg += '<circle cx="100" cy="100" r="' + R + '" fill="none" stroke="' + it.color + '" stroke-width="30" ' +
        'stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" ' +
        'stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 100 100)">' +
        '<title>' + it.label + ' ' + CF.tonsText(it.kg, 2) + ' t（' + (share * 100).toFixed(1) + '%）</title></circle>';
      offset += share * C;
    });
    svg += '</svg>';
    el.innerHTML = svg;
  }

  /* ---------------- 条形图：与基准线对比 ---------------- */
  function bars(el, rows) {
    if (!el) return;
    clear(el);

    var max = rows.reduce(function (m, r) { return Math.max(m, r.kg); }, 0);
    var axisMax = Math.max(max * 1.28, 1000);

    if (hasLib()) {
      mount(el, {
        backgroundColor: 'transparent',
        grid: { left: 6, right: 64, top: 10, bottom: 6, containLabel: true },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: 'rgba(12,43,31,.94)',
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: '#f8fafc', fontSize: 12 },
          formatter: function (params) {
            var p = params[0];
            var row = rows[p.dataIndex] || {};
            return '<b>' + p.name + '</b><br/>' + CF.tonsText(row.kg, 2) + ' 吨 CO₂e / 年' +
              (row.note ? '<br/><span style="opacity:.7">' + row.note + '</span>' : '');
          }
        },
        xAxis: {
          type: 'value',
          max: axisMax,
          splitLine: { lineStyle: { color: '#eef2f0' } },
          axisLabel: { color: '#6b8578', fontSize: 10, formatter: function (v) { return (v / 1000) + ' t'; } },
          axisLine: { show: false },
          axisTick: { show: false }
        },
        yAxis: {
          type: 'category',
          data: rows.map(function (r) { return r.label; }),
          axisTick: { show: false },
          axisLine: { show: false },
          axisLabel: { color: '#35594a', fontSize: 11 }
        },
        series: [{
          type: 'bar',
          barWidth: 16,
          data: rows.map(function (r) {
            return {
              value: Math.round(r.kg),
              itemStyle: {
                color: r.color,
                opacity: r.you ? 1 : 0.62,
                borderRadius: [0, 9, 9, 0]
              }
            };
          }),
          label: {
            show: true,
            position: 'right',
            distance: 6,
            color: '#35594a',
            fontSize: 11,
            fontWeight: 600,
            formatter: function (p) { return (p.value / 1000).toFixed(2) + ' t'; }
          }
        }]
      });
      return;
    }

    /* --- 兜底：HTML 条形图 --- */
    var html = '';
    rows.slice().reverse().forEach(function (r) {
      var pct = axisMax > 0 ? Math.max(2, (r.kg / axisMax) * 100) : 2;
      html += '<div class="fb-bar-row">' +
        '<span class="fb-bar-label"' + (r.you ? ' style="font-weight:800;color:#059669"' : '') + '>' + r.label + '</span>' +
        '<span class="fb-bar-track"><span class="fb-bar-fill" style="width:' + pct.toFixed(1) + '%;background:' + r.color +
        ';opacity:' + (r.you ? 1 : 0.62) + '"></span></span>' +
        '<span class="fb-bar-value">' + CF.tonsText(r.kg, 2) + ' t</span>' +
        '</div>';
    });
    el.innerHTML = html;
  }

  /* ---------------- 折线图：历史趋势 ---------------- */
  function line(el, labels, values) {
    if (!el) return;
    clear(el);

    if (hasLib()) {
      mount(el, {
        backgroundColor: 'transparent',
        grid: { left: 4, right: 12, top: 30, bottom: 4, containLabel: true },
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(12,43,31,.94)',
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: '#f8fafc', fontSize: 12 },
          formatter: function (params) {
            var p = params[0];
            return p.name + '<br/><b>' + Number(p.value).toFixed(2) + ' t</b> CO₂e';
          }
        },
        xAxis: {
          type: 'category',
          data: labels,
          boundaryGap: false,
          axisLine: { lineStyle: { color: '#d3e2da' } },
          axisTick: { show: false },
          axisLabel: { color: '#6b8578', fontSize: 10 }
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: '#6b8578', fontSize: 10, formatter: function (v) { return v + ' t'; } },
          splitLine: { lineStyle: { color: '#eef2f0' } }
        },
        series: [{
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: values,
          lineStyle: { width: 3, color: '#16a34a' },
itemStyle: { color: '#16a34a', borderColor: '#fff', borderWidth: 2 }, label: { show: true, position: 'top', distance: 6, color: '#35594a', fontSize: 10, fontWeight: 600, formatter: function (p) { return (p.dataIndex === 0 || p.dataIndex === values.length - 1) ? Number(p.value).toFixed(2) + 't' : ''; } },
          areaStyle: {
            color: {
              type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(22,163,74,.26)' },
                { offset: 1, color: 'rgba(22,163,74,.02)' }
              ]
            }
          }
        }]
      });
      return;
    }

    /* --- 兜底：SVG 折线 --- */
    var W = 320, H = 120, pad = 12;
    var n = values.length;
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var span = Math.max(max * 1.1, 1);
    var pts = values.map(function (v, i) {
      var x = n === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (n - 1);
      var y = H - pad - (v / span) * (H - pad * 2);
      return [x, y];
    });
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var area = d + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (H - pad) + ' L' + pts[0][0].toFixed(1) + ' ' + (H - pad) + ' Z';
    var dots = pts.map(function (p) {
      return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.2" fill="#16a34a" stroke="#fff" stroke-width="2"/>';
    }).join('');

    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="width:100%;height:100%" role="img" aria-label="趋势折线图">' +
      '<path d="' + area + '" fill="rgba(22,163,74,.14)"/>' +
      '<path d="' + d + '" fill="none" stroke="#16a34a" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
      dots + '</svg>';
  }

  /* ---------------- 自适应 ---------------- */
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      instances.forEach(function (item) {
        if (item.chart && !item.chart.isDisposed()) {
          try { item.chart.resize(); } catch (e) { /* ignore */ }
        }
      });
    }, 140);
  });

  CF.charts = {
    ensureLib: ensureLib, path: path,
    hasLib: hasLib,
    donut: donut,
    bars: bars,
    line: line
  };
  /* ---------------- 减排路径图：现状 → 逐项减排 → 目标 ---------------- */
  /* 三条基准线优先读 factors.js 里的 CF.BENCHMARKS，保证和条形图、等级徽章同源；
     没有引 factors.js（单独预览）时退回默认值。2026-12-03 改：原先写死在这里，
     基准线一改，路径图会和条形图对不上。 */
  function pathBases() {
    var list = (window.CF && window.CF.BENCHMARKS) || [];
    if (list.length >= 3) {
      return list.slice(0, 3).map(function (b) {
        return {
          label: String(b.label).replace('巴黎协定目标', '巴黎目标') + ' ' + (b.value / 1000).toFixed(1) + ' t',
          y: b.value / 1000,
          color: b.color
        };
      });
    }
    return [
      { label: '全国人均 8.0 t', y: 8.0, color: '#f59e0b' },
      { label: '全球人均 4.7 t', y: 4.7, color: '#0ea5e9' },
      { label: '巴黎目标 2.0 t', y: 2.0, color: '#16a34a' }
    ];
  }

  function path(el, steps, values) {
    if (!el) return;
    clear(el);    steps = steps || [];
    values = values || [];
    if (!values.length) {
      el.innerHTML = '<div style="height:100%;display:grid;place-items:center;color:#6b8578;font-size:13px">暂无路径数据</div>';
      return;
    }

    var bases = pathBases();
    var top = Math.max(Math.max.apply(null, values) * 1.15, bases[0].y * 1.08);

    if (hasLib()) {
      mount(el, {
        backgroundColor: 'transparent',
        grid: { left: 12, right: 60, top: 32, bottom: 8, containLabel: true },
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(12,43,31,.94)',
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: '#f8fafc', fontSize: 12 },
          formatter: function (ps) {
            var p = ps[0];
            return '<b>' + p.name + '</b><br/>' + Number(p.value).toFixed(2) + ' 吨 CO₂e';
          }
        },
        xAxis: {
          type: 'category',
          data: steps,
          boundaryGap: false,
          axisLine: { lineStyle: { color: '#d3e2da' } },
          axisTick: { show: false },
          axisLabel: { color: '#6b8578', fontSize: 10, interval: 0 }
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: top,
          name: '吨 / 年',
          nameTextStyle: { color: '#6b8578', fontSize: 10, padding: [0, 0, 6, 0] },
          axisLabel: { color: '#6b8578', fontSize: 10 },
          splitLine: { lineStyle: { color: '#eef2f0' } }
        },
        series: [{
          type: 'line',
          smooth: true,
          symbolSize: 8,
          data: values,
          lineStyle: { width: 3, color: '#0f874c' },
          itemStyle: { color: '#0f874c', borderColor: '#fff', borderWidth: 2 },
          areaStyle: {
            color: {
              type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(15,135,76,.26)' },
                { offset: 1, color: 'rgba(15,135,76,.03)' }
              ]
            }
          },
          label: {
            show: true, position: 'top', distance: 6,
            color: '#35594a', fontSize: 10, fontWeight: 600,
            formatter: function (p) { return Number(p.value).toFixed(2) + 't'; }
          },
          markLine: {
            silent: true, symbol: 'none',
            data: bases.map(function (b) {
              return {
                yAxis: b.y,
                lineStyle: { color: b.color, type: 'dashed', width: 1.2 },
                label: { formatter: b.label, position: 'insideEndTop', color: b.color, fontSize: 10 }
              };
            })
          }
        }]
      });
      return;
    }

    /* --- 兜底：手写 SVG --- */
    var W = 320, H = 180, padL = 34, padR = 12, padT = 12, padB = 26;
    var n = values.length;
    function sx(i) { return n <= 1 ? padL : padL + i * (W - padL - padR) / (n - 1); }
    function sy(v) { return H - padB - (v / top) * (H - padT - padB); }

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%" role="img" aria-label="减排路径图">';

    bases.forEach(function (b) {
      var y = sy(b.y);
      if (y < padT - 2 || y > H - padB + 2) return;
      svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + b.color + '" stroke-width="1" stroke-dasharray="4 4"/>';
      svg += '<text x="' + (padL - 4) + '" y="' + (y + 3).toFixed(1) + '" font-size="8" fill="' + b.color + '" text-anchor="end">' + b.y.toFixed(1) + '</text>';
    });

    var pts = values.map(function (v, i) { return [sx(i), sy(v)]; });
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var area = d + ' L' + pts[n - 1][0].toFixed(1) + ' ' + (H - padB) + ' L' + pts[0][0].toFixed(1) + ' ' + (H - padB) + ' Z';
    svg += '<path d="' + area + '" fill="rgba(15,135,76,.12)"/>';
    svg += '<path d="' + d + '" fill="none" stroke="#0f874c" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';

    pts.forEach(function (p, i) {
      svg += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.2" fill="#0f874c" stroke="#fff" stroke-width="2"/>';
      svg += '<text x="' + p[0].toFixed(1) + '" y="' + (p[1] - 8).toFixed(1) + '" font-size="9" fill="#35594a" text-anchor="middle">' + values[i].toFixed(2) + '</text>';
    });

    svg += '<text x="' + padL + '" y="' + (H - 8) + '" font-size="8" fill="#6b8578">' + (steps[0] || '现状') + ' → ' + (steps[n - 1] || '目标') + '</text>';
    svg += '</svg>';
    el.innerHTML = svg;
  }
})(window.CF);
