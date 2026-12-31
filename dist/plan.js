/* 雨天安排：哪些項目是雨備、取代哪一站，以及平常／雨天各自的站序。網頁（app.js）與伺服器（api/_lib/route.js、trip.js）共用。
   - 雨備＝items.backup_for 有值：'auto' 取代同一天時段重疊最多的那一站，或直接寫要取代的項目 id。平常完全不出現，打開雨天安排後才換上去。
   - 沒有可以取代的站時，雨備在雨天多排成一站。
   - 只有 rain 文字、沒有雨備地點的項目：站序不變，網頁在雨天顯示那段文字。
   - 舊寫法：時間裡的「（雨備）」、標題開頭的「【雨備】」也算雨備，畫面上一律拿掉，存檔時改成 backup_for。 */
(function (root) {
  'use strict';
  var WORD = '(?:雨備|雨天備案|rain backup)';
  var TAG = new RegExp('\\s*[（(]\\s*' + WORD + '[^（）()]*[）)]', 'i'), HEAD = new RegExp('^\\s*[【［\\[（(]\\s*' + WORD + '\\s*[】］\\]）)]\\s*', 'i');
  var LEAD = /^\s*(?:正式行程|備用行程(?:（[^）]*）)?|Main itinerary|Backup only(?: \([^)]*\))?)\s*[：:]\s*/;
  var TRANSIT = /交通|包車|步行|快艇|渡輪|航班|火車|計程車|提醒/;
  function marked(row) { return TAG.test(String(row.time || '')) || HEAD.test(String(row.title || '')); }
  function isBackup(row) { return !!row.backup_for || marked(row); }
  function cleanTime(t) { return String(t || '').replace(TAG, '').trim(); }
  function cleanTitle(t) { return String(t || '').replace(HEAD, ''); }
  // 說明開頭用來區分兩站的「正式行程：」「備用行程（…）：」：已經有標籤，不用再寫一次
  function cleanNote(t) { var s = String(t || ''), o = s.replace(LEAD, ''); return o === s ? s : o.charAt(0).toUpperCase() + o.slice(1); }
  // 把舊寫法換掉時要改的欄位；譯文跟著原文的鑰匙搬家（keyOf：文字 → i18n 裡的鑰匙）
  function tidy(row, keyOf) {
    var out = {}, moved = null;
    [['time', cleanTime], ['title', cleanTitle]].forEach(function (f) {
      var was = String(row[f[0]] || ''), now = f[1](was);
      if (now === was) return;
      out[f[0]] = now;
      Object.keys(row.i18n || {}).forEach(function (l) {
        var v = row.i18n[l][keyOf(was)]; if (v === undefined) return;
        moved = moved || JSON.parse(JSON.stringify(row.i18n)); delete moved[l][keyOf(was)]; moved[l][keyOf(now)] = f[1](v);
      });
    });
    if (moved) out.i18n = moved;
    return out;
  }
  // [開始, 結束]（分鐘）；只有開始時間時當成 60 分鐘，跨過午夜往後加一天
  function span(row) {
    var m = String(row.time || '').match(/\d{1,2}:\d{2}/g);
    if (!m) return null;
    var n = m.map(function (s) { var p = s.split(':'); return +p[0] * 60 + +p[1]; }), a = n[0], b = n.length > 1 ? n[1] : a + 60;
    if (b < a) b += 1440;
    return [a, b];
  }
  var located = function (r) { return r.lat != null && r.lng != null; };
  // 可以被雨備取代的站：不是雨備，也不是交通這種過場列
  function replaceable(r) { return !isBackup(r) && (located(r) || !TRANSIT.test(String(r.type || ''))); }
  // 一天的項目（已排序）→ { 雨備 id: 被取代的項目 id }；沒有對象的雨備不在裡面
  function links(rows) {
    var out = {};
    rows.forEach(function (b, bi) {
      if (!isBackup(b)) return;
      var pick = rows.filter(function (r) { return r.id === b.backup_for && replaceable(r); })[0];
      if (pick) { out[b.id] = pick.id; return; }
      var s = span(b), best = null;
      if (!s) return;
      rows.forEach(function (r, i) {
        var t = replaceable(r) && span(r);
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

  var api = { isBackup: isBackup, replaceable: replaceable, tidy: tidy, cleanTime: cleanTime, cleanTitle: cleanTitle, cleanNote: cleanNote, links: links, order: order, points: points, legKey: legKey, legKeys: legKeys };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TRIP_PLAN = api;
})(this);
