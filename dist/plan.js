/* 雨天安排：哪些項目是雨備、取代哪一站，以及平常／雨天各自的站序。網頁（app.js）與伺服器（api/_lib/route.js、trip.js）共用。
   - 雨備＝時間裡寫了「（雨備）」的項目，例如「14:00–15:45（雨備）」。平常完全不出現；打開雨天安排後，取代同一天時段重疊最多的那一站。
   - 沒有時段重疊的項目時，雨備在雨天多排成一站，不取代任何項目。
   - 只有 rain 文字、沒有雨備地點的項目：站序不變，網頁在雨天顯示那段文字。 */
(function (root) {
  'use strict';
  var TAG = /\s*[（(]\s*(?:雨備|雨天備案|rain backup)[^（）()]*[）)]/i;
  var TRANSIT = /交通|包車|步行|快艇|渡輪|航班|火車|計程車|提醒/;
  function isBackup(row) { return TAG.test(String(row.time || '')); }
  function cleanTime(t) { return String(t || '').replace(TAG, '').trim(); }
  // [開始, 結束]（分鐘）；只有開始時間時當成 60 分鐘，跨過午夜往後加一天
  function span(row) {
    var m = String(row.time || '').match(/\d{1,2}:\d{2}/g);
    if (!m) return null;
    var n = m.map(function (s) { var p = s.split(':'); return +p[0] * 60 + +p[1]; }), a = n[0], b = n.length > 1 ? n[1] : a + 60;
    if (b < a) b += 1440;
    return [a, b];
  }
  var located = function (r) { return r.lat != null && r.lng != null; };
  // 一天的項目（已排序）→ { 雨備 id: 被取代的項目 id }；沒有對象的雨備不在裡面
  function links(rows) {
    var out = {};
    rows.forEach(function (b, bi) {
      var s = isBackup(b) && span(b), best = null;
      if (!s) return;
      rows.forEach(function (r, i) {
        var t = !isBackup(r) && (located(r) || !TRANSIT.test(String(r.type || ''))) && span(r);
        if (!t) return;
        var over = Math.min(s[1], t[1]) - Math.max(s[0], t[0]);
        if (over <= 0) return;
        // 重疊一樣多時：有位置的優先，再來是離雨備最近的
        var k = [over, located(r) ? 1 : 0, -Math.abs(i - bi)];
        if (!best || k[0] > best.k[0] || (k[0] === best.k[0] && (k[1] > best.k[1] || (k[1] === best.k[1] && k[2] > best.k[2])))) best = { id: r.id, k: k };
      });
      if (best) out[b.id] = best.id;
    });
    return out;
  }
  // 平常的站序拿掉雨備；雨天把雨備放到它取代的那一站的位置
  function order(rows, rain) {
    if (!rain) return rows.filter(function (r) { return !isBackup(r); });
    var l = links(rows), by = {};
    rows.forEach(function (r) { if (l[r.id] !== undefined) (by[l[r.id]] = by[l[r.id]] || []).push(r); });
    return rows.reduce(function (a, r) { return l[r.id] !== undefined ? a : a.concat(by[r.id] || [r]); }, []);
  }
  function metres(a, b) {
    var k = Math.cos((+a.lat + +b.lat) * Math.PI / 360);
    return 111195 * Math.hypot((b.lng - a.lng) * k, b.lat - a.lat);
  }
  // 有位置的站 → [緯度, 經度, 怎麼到這一站]。從雨備出發、原本設步行但其實很遠的，改成開車
  function points(rows) {
    var p = rows.filter(located);
    return p.map(function (r, i) {
      var m = r.travel_mode || 'car', prev = p[i - 1];
      if (m === 'walk' && prev && isBackup(prev) && metres(prev, r) > 1500) m = 'car';
      return [+r.lat, +r.lng, m];
    });
  }
  var pt = function (p) { return (+p[0]).toFixed(5) + ',' + (+p[1]).toFixed(5); };
  // 一段路線的名字：起點>終點@交通方式
  function legKey(a, b) { return pt(a) + '>' + pt(b) + '@' + (b[2] || 'car'); }
  function legKeys(pts) { return pts.slice(1).map(function (b, i) { return legKey(pts[i], b); }); }

  var api = { isBackup: isBackup, cleanTime: cleanTime, links: links, order: order, points: points, legKey: legKey, legKeys: legKeys };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TRIP_PLAN = api;
})(this);
