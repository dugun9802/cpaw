(function () {
  'use strict';

  var TOTAL = 100;
  var CLUSTERS = {
    0: { name: '출근형', color: '#2a9d8f' },
    1: { name: '주말·여가형', color: '#e9a23b' },
    2: { name: '고이용형', color: '#6a4c93' },
    3: { name: '퇴근형', color: '#3a86ff' }
  };
  var CIDS = [0, 1, 2, 3];
  var stations = window.STATIONS;

  // 군집별 일평균 내림차순 정렬
  var byCluster = {};
  CIDS.forEach(function (c) {
    byCluster[c] = stations.filter(function (s) { return s.c === c; })
      .sort(function (a, b) { return b.avg - a.avg; });
  });

  var weights = { 0: 25, 1: 25, 2: 25, 3: 25 };      // 슬라이더 값(미적용 포함)
  var applied = { 0: 25, 1: 25, 2: 25, 3: 25 };      // 재계산 시 적용된 값
  var selected = [];                                 // 선발된 대여소
  var selectedSet = new Set();
  var quota = {};
  var markers = {};                                  // id -> circleMarker
  var sortKey = 'avg', sortDir = -1, guFilter = '전체';

  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n, d) { return Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); };
  var pct = function (x) { return (x * 100).toFixed(1) + '%'; };

  /* ---------- 선발 로직 ---------- */
  function allocate(w) {
    var sum = CIDS.reduce(function (a, c) { return a + w[c]; }, 0);
    var share = {};
    CIDS.forEach(function (c) { share[c] = sum > 0 ? w[c] / sum : 1 / CIDS.length; });
    var q = {}, rem = TOTAL;
    // 최대잔여법
    var fr = CIDS.map(function (c) {
      var raw = share[c] * TOTAL;
      q[c] = Math.floor(raw);
      rem -= q[c];
      return { c: c, f: raw - q[c] };
    }).sort(function (a, b) { return b.f - a.f; });
    for (var i = 0; rem > 0; i++, rem--) q[fr[i % fr.length].c]++;
    // 군집 대여소 수를 넘는 몫은 다른 군집으로 재배분
    var over = 0;
    CIDS.forEach(function (c) {
      if (q[c] > byCluster[c].length) { over += q[c] - byCluster[c].length; q[c] = byCluster[c].length; }
    });
    while (over > 0) {
      var cand = CIDS.filter(function (c) { return q[c] < byCluster[c].length && w[c] > 0; });
      if (!cand.length) cand = CIDS.filter(function (c) { return q[c] < byCluster[c].length; });
      if (!cand.length) break;
      cand.sort(function (a, b) { return w[b] - w[a]; });
      q[cand[0]]++; over--;
    }
    return q;
  }

  function select() {
    quota = allocate(applied);
    selected = [];
    CIDS.forEach(function (c) { selected = selected.concat(byCluster[c].slice(0, quota[c])); });
    selected.sort(function (a, b) { return b.avg - a.avg; });
    selected.forEach(function (s, i) { s.rank = i + 1; });
    selectedSet = new Set(selected.map(function (s) { return s.id; }));
  }

  /* ---------- 지도 ---------- */
  var map = L.map('map', { preferCanvas: true, zoomControl: true }).setView([37.5530, 126.9780], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  var showUnselected = true;
  var clusterOn = { 0: true, 1: true, 2: true, 3: true };

  function popupHtml(s) {
    return '<b>' + esc(s.name) + '</b><br>' + s.gu + ' · ' + CLUSTERS[s.c].name +
      (selectedSet.has(s.id) ? ' · <span style="color:#d00">선발 #' + s.rank + '</span>' : '') +
      '<br>일평균 ' + fmt(s.avg, 1) + '건<br>출근 ' + pct(s.am) + ' · 퇴근 ' + pct(s.pm) + ' · 주말 ' + pct(s.wk) +
      '<br>누적 ' + fmt(s.total) + '건';
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }

  stations.forEach(function (s) {
    var m = L.circleMarker([s.lat, s.lon], { radius: 4, weight: 0.5, color: '#ffffff', fillColor: CLUSTERS[s.c].color, fillOpacity: 0.7 });
    m.bindPopup(function () { return popupHtml(s); });
    m.addTo(map);
    markers[s.id] = m;
  });

  function styleMarkers() {
    stations.forEach(function (s) {
      var m = markers[s.id], sel = selectedSet.has(s.id), col = CLUSTERS[s.c].color;
      var visible = clusterOn[s.c] && (sel || showUnselected);
      if (sel) {
        m.setStyle({ radius: 8, weight: 3.5, color: '#ff0000', fillColor: col, fillOpacity: visible ? 0.95 : 0, opacity: visible ? 1 : 0 });
      } else {
        m.setStyle({ radius: 4, weight: 0.5, color: '#ffffff', fillColor: col, fillOpacity: visible ? 0.55 : 0, opacity: visible ? 0.8 : 0 });
      }
    });
    selected.forEach(function (s) { if (clusterOn[s.c]) markers[s.id].bringToFront(); });
  }

  /* ---------- 슬라이더 ---------- */
  function buildSliders() {
    var el = $('sliders');
    el.innerHTML = '';
    CIDS.forEach(function (c) {
      var d = document.createElement('div');
      d.className = 'slider';
      d.innerHTML =
        '<div class="row"><span class="name"><i class="dot" style="background:' + CLUSTERS[c].color + '"></i>' +
        '군집 ' + c + ' · ' + CLUSTERS[c].name + '</span><b id="wv' + c + '"></b></div>' +
        '<input type="range" id="w' + c + '" min="0" max="100" step="1" value="' + weights[c] + '">' +
        '<div class="meta"><span>전체 ' + fmt(byCluster[c].length) + '개</span><span id="wq' + c + '"></span></div>';
      el.appendChild(d);
      d.querySelector('input').addEventListener('input', function (e) {
        weights[c] = Number(e.target.value);
        updateSliderLabels();
        $('btn-recalc').classList.add('dirty');
      });
    });
    updateSliderLabels();
  }
  function updateSliderLabels() {
    var sum = CIDS.reduce(function (a, c) { return a + weights[c]; }, 0);
    CIDS.forEach(function (c) {
      var p = sum > 0 ? weights[c] / sum * 100 : 25;
      $('wv' + c).textContent = p.toFixed(0) + '%';
      $('wq' + c).textContent = '현재 선발 ' + (quota[c] != null ? quota[c] : 0) + '개';
    });
  }

  /* ---------- 범례 ---------- */
  function buildLegend() {
    var h = '';
    CIDS.forEach(function (c) {
      h += '<label><input type="checkbox" data-c="' + c + '" checked><i class="dot" style="background:' + CLUSTERS[c].color + '"></i>' + CLUSTERS[c].name + '</label>';
    });
    h += '<label><span class="sel"></span>선발 100개</label>';
    h += '<label><input type="checkbox" id="chk-unsel" checked>미선발 대여소 표시</label>';
    $('legend').innerHTML = h;
    $('legend').querySelectorAll('input[data-c]').forEach(function (i) {
      i.addEventListener('change', function () { clusterOn[i.dataset.c] = i.checked; styleMarkers(); });
    });
    $('chk-unsel').addEventListener('change', function (e) { showUnselected = e.target.checked; styleMarkers(); });
  }

  /* ---------- 요약 ---------- */
  function renderCards() {
    var n = selected.length;
    var avgSum = selected.reduce(function (a, s) { return a + s.avg; }, 0);
    var totSum = selected.reduce(function (a, s) { return a + s.total; }, 0);
    var all = stations.reduce(function (a, s) { return a + s.avg; }, 0);
    var guN = new Set(selected.map(function (s) { return s.gu; })).size;
    var cards = [
      ['선발 대여소', n + '개', '전체 ' + fmt(stations.length) + '개 중'],
      ['일평균 이용(합)', fmt(avgSum) + '건', '전체 대비 ' + (avgSum / all * 100).toFixed(1) + '%'],
      ['대여소당 일평균', fmt(avgSum / n, 1) + '건', '전체 평균 ' + fmt(all / stations.length, 1) + '건'],
      ['포함 자치구', guN + '개', '누적 이용 ' + fmt(totSum) + '건']
    ];
    $('cards').innerHTML = cards.map(function (c) {
      return '<div class="card"><div class="k">' + c[0] + '</div><div class="v">' + c[1] + '</div><div class="s">' + c[2] + '</div></div>';
    }).join('');
  }

  function guCounts() {
    var m = {};
    selected.forEach(function (s) {
      m[s.gu] = m[s.gu] || { total: 0, 0: 0, 1: 0, 2: 0, 3: 0 };
      m[s.gu].total++; m[s.gu][s.c]++;
    });
    return Object.keys(m).map(function (g) { return { gu: g, v: m[g] }; })
      .sort(function (a, b) { return b.v.total - a.v.total || a.gu.localeCompare(b.gu, 'ko'); });
  }

  function renderGu() {
    var list = guCounts(), max = list.length ? list[0].v.total : 1;
    $('gu-bars').innerHTML = list.map(function (r) {
      var segs = CIDS.map(function (c) {
        return '<i style="width:' + (r.v[c] / max * 100) + '%;background:' + CLUSTERS[c].color + '"></i>';
      }).join('');
      return '<div class="gu-row' + (guFilter === r.gu ? ' active' : '') + '" data-gu="' + r.gu + '"><span class="name">' + r.gu +
        '</span><div class="bar">' + segs + '</div><span class="n">' + r.v.total + '</span></div>';
    }).join('');
    $('gu-bars').querySelectorAll('.gu-row').forEach(function (el) {
      el.addEventListener('click', function () {
        guFilter = guFilter === el.dataset.gu ? '전체' : el.dataset.gu;
        $('gu-select').value = guFilter; renderGu(); renderTable();
      });
    });
    var sel = $('gu-select');
    sel.innerHTML = '<option value="전체">전체 (' + selected.length + ')</option>' + list.map(function (r) {
      return '<option value="' + r.gu + '">' + r.gu + ' (' + r.v.total + ')</option>';
    }).join('');
    if (!list.some(function (r) { return r.gu === guFilter; })) guFilter = '전체';
    sel.value = guFilter;
  }

  function renderTable() {
    var rows = selected.filter(function (s) { return guFilter === '전체' || s.gu === guFilter; });
    var k = sortKey, d = sortDir;
    rows = rows.slice().sort(function (a, b) {
      var x = a[k], y = b[k];
      if (typeof x === 'string') return d * x.localeCompare(y, 'ko');
      return d * (x - y);
    });
    document.querySelector('#tbl tbody').innerHTML = rows.map(function (s) {
      return '<tr data-id="' + s.id + '"><td>' + s.rank + '</td><td>' + esc(s.name) + '</td><td>' + s.gu +
        '</td><td><span class="tag"><i class="dot" style="background:' + CLUSTERS[s.c].color + '"></i>' + CLUSTERS[s.c].name + '</span></td>' +
        '<td class="num">' + fmt(s.avg, 1) + '</td><td class="num">' + pct(s.am) + '</td><td class="num">' + pct(s.pm) +
        '</td><td class="num">' + pct(s.wk) + '</td><td class="num">' + fmt(s.total) + '</td></tr>';
    }).join('');
    document.querySelectorAll('#tbl th').forEach(function (th) {
      th.classList.toggle('sorted', th.dataset.k === k);
      th.classList.toggle('desc', th.dataset.k === k && d < 0);
    });
    document.querySelectorAll('#tbl tbody tr').forEach(function (tr) {
      tr.addEventListener('click', function () {
        var m = markers[tr.dataset.id];
        map.flyTo(m.getLatLng(), 16, { duration: 0.8 });
        m.openPopup();
        $('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  }

  /* ---------- 이벤트 ---------- */
  function refresh() {
    updateSliderLabels(); styleMarkers(); renderCards(); renderGu(); renderTable();
  }
  $('btn-recalc').addEventListener('click', function () {
    CIDS.forEach(function (c) { applied[c] = weights[c]; });
    select(); refresh();
    this.classList.remove('dirty');
  });
  $('btn-reset').addEventListener('click', function () {
    CIDS.forEach(function (c) { weights[c] = 25; applied[c] = 25; $('w' + c).value = 25; });
    select(); refresh();
    $('btn-recalc').classList.remove('dirty');
  });
  $('gu-select').addEventListener('change', function (e) { guFilter = e.target.value; renderGu(); renderTable(); });
  document.querySelectorAll('#tbl th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.dataset.k === 'rank' ? 'rank' : th.dataset.k;
      if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = (k === 'name' || k === 'gu' || k === 'rank') ? 1 : -1; }
      renderTable();
    });
  });

  /* ---------- 시작 ---------- */
  buildSliders(); buildLegend(); select(); refresh();
  var b = L.latLngBounds(selected.map(function (s) { return [s.lat, s.lon]; }));
  map.fitBounds(b.pad(0.1));
})();
