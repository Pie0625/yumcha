// Nearby page: finds where you are, looks up the real cafes around you on OpenStreetMap,
// and shows them nearest first with a map, directions, phone and website when known.
// If the community is switched on (Supabase), each cafe also shows what people have posted.
(function () {
  'use strict';

  var Y = window.Yumcha;
  var A = Y.auth;
  var host = document.getElementById('nearby');
  if (!host) return;
  var esc = Y.escapeHtml;

  var ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  var TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  var ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';
  var SHOW = 30;               // how many cafes to show
  var CACHE_MINUTES = 10;
  var BUCKET = 'post-photos';
  var PHOTO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/;

  var state = {
    pos: null,          // { lat, lng, acc }
    radius: 1000,
    places: [],         // everything found, with distances, nearest first
    center: null,       // where the last search was made
    searching: false,
    following: false,
    watchId: null,
    community: {},      // place ref -> summary
    lastDrawn: null     // position the list was last drawn for
  };

  host.innerHTML =
    '<div class="near-bar">' +
      '<button type="button" class="btn" id="near-find">Find cafes near me</button>' +
      '<div class="field"><label for="near-radius">Search within</label>' +
        '<select id="near-radius"><option value="500">500 m</option><option value="1000" selected>1 km</option>' +
        '<option value="2000">2 km</option><option value="5000">5 km</option></select></div>' +
      '<button type="button" class="btn btn-ghost" id="near-follow" aria-pressed="false" hidden>Follow me</button>' +
    '</div>' +
    '<p class="near-status" id="near-status" role="status" aria-live="polite">Press the button and allow location to see real cafes around you.</p>' +
    '<div class="map near-map" id="near-map" role="region" aria-label="Map of cafes near you" hidden></div>' +
    '<ul class="places" id="near-list"></ul>' +
    '<div class="feed-more"><button type="button" class="btn btn-ghost" id="near-more" hidden>Show more</button></div>';

  var findBtn = host.querySelector('#near-find');
  var radiusSel = host.querySelector('#near-radius');
  var followBtn = host.querySelector('#near-follow');
  var statusEl = host.querySelector('#near-status');
  var mapEl = host.querySelector('#near-map');
  var listEl = host.querySelector('#near-list');
  var moreBtn = host.querySelector('#near-more');
  var shown = SHOW;

  function setStatus(text) { statusEl.textContent = text; }

  // ------------------------------------------------------------------ distance
  function distanceKm(a, b) {
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad, dLng = (b.lng - a.lng) * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }
  function formatDistance(km) {
    if (km < 0.1) return '< 100 m';
    if (km < 1) return Math.round(km * 100) * 10 + ' m';
    return km.toFixed(1) + ' km';
  }
  function walkText(km) { return km > 3 ? '' : '~' + Math.max(1, Math.round(km / 5 * 60)) + ' min walk'; }

  // ------------------------------------------------------------------ OpenStreetMap data
  // Everything in OpenStreetMap is typed in by volunteers, so it is treated as untrusted text.
  function safeUrl(raw) {
    var t = String(raw || '').split(';')[0].trim();
    if (!t || t.length > 300) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = 'https://' + t;
    try {
      var u = new URL(t);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      if (u.hostname.indexOf('.') === -1) return null;
      return u;
    } catch (e) { return null; }
  }
  function cleanPhone(raw) {
    var first = String(raw || '').split(';')[0].trim();
    var digits = first.replace(/[^\d+]/g, '');
    if (!/^\+?\d{6,15}$/.test(digits)) return null;
    return { text: first.slice(0, 30), tel: digits };
  }

  function parsePlace(el) {
    var t = el.tags || {};
    var name = String(t.name || t['name:en'] || '').trim();
    if (!name) return null;
    var lat = el.lat != null ? el.lat : (el.center && el.center.lat);
    var lng = el.lon != null ? el.lon : (el.center && el.center.lon);
    if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return null;
    if (!/^(node|way|relation)$/.test(el.type) || !/^[0-9]{1,12}$/.test(String(el.id))) return null;

    var street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
    var address = [street, t['addr:suburb'] || t['addr:city'] || t['addr:district']].filter(Boolean).join(', ');
    var site = safeUrl(t.website || t['contact:website'] || t.url);
    var features = [];
    if (/^(wlan|yes|wifi)$/i.test(t.internet_access || '')) features.push('Wi-Fi');
    if (t.outdoor_seating === 'yes') features.push('Outdoor seating');
    if (t.takeaway === 'yes') features.push('Takeaway');
    if (t.wheelchair === 'yes') features.push('Wheelchair friendly');
    if (t.air_conditioning === 'yes') features.push('Air-conditioned');

    return {
      ref: 'osm:' + el.type + '/' + el.id,
      name: name.slice(0, 80),
      lat: lat, lng: lng,
      address: address.slice(0, 120),
      phone: cleanPhone(t.phone || t['contact:phone']),
      site: site ? { href: site.href, host: site.hostname.replace(/^www\./, '') } : null,
      hours: String(t.opening_hours || '').slice(0, 160),
      features: features
    };
  }

  function overpassQuery(lat, lng, r) {
    var around = '(around:' + Math.round(r) + ',' + lat.toFixed(5) + ',' + lng.toFixed(5) + ')';
    return '[out:json][timeout:25];(node["amenity"="cafe"]' + around + ';way["amenity"="cafe"]' + around +
      ';relation["amenity"="cafe"]' + around + ');out center tags 250;';
  }

  function fetchOverpass(url, query) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 28000);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
      signal: ctl ? ctl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('Overpass ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || !Array.isArray(data.elements)) throw new Error('Overpass: unexpected answer');
      return data.elements;
    }).then(function (x) { clearTimeout(timer); return x; }, function (e) { clearTimeout(timer); throw e; });
  }

  function lookUp(lat, lng, r) {
    var key = 'yumcha-near:' + lat.toFixed(3) + ',' + lng.toFixed(3) + ':' + r;
    try {
      var hit = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (hit && Date.now() - hit.t < CACHE_MINUTES * 60000 && Array.isArray(hit.places)) return Promise.resolve(hit.places);
    } catch (e) { /* no cache, that is fine */ }

    var query = overpassQuery(lat, lng, r);
    var attempt = function (i) {
      return fetchOverpass(ENDPOINTS[i], query).catch(function (err) {
        if (i + 1 < ENDPOINTS.length) return attempt(i + 1);
        throw err;
      });
    };
    return attempt(0).then(function (elements) {
      var seen = {}, places = [];
      elements.forEach(function (el) {
        var p = parsePlace(el);
        if (p && !seen[p.ref]) { seen[p.ref] = true; places.push(p); }
      });
      try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), places: places })); } catch (e) { /* ignore */ }
      return places;
    });
  }

  // ------------------------------------------------------------------ community
  function summarise(rows) {
    var out = {};
    rows.forEach(function (r) {
      var s = out[r.place_ref] = out[r.place_ref] || { n: 0, env: 0, food: 0, price: 0, photos: [], quote: null };
      s.n++; s.env += r.rating_environment; s.food += r.rating_food; s.price += r.rating_price;
      (r.photos || []).forEach(function (p) { if (PHOTO_PATH.test(p) && s.photos.length < 3) s.photos.push(p); });
      if (!s.quote && r.body) s.quote = { text: String(r.body).slice(0, 150), by: r.author_name };
    });
    return out;
  }

  function loadCommunity(places) {
    if (!A || !A.enabled || !places.length) return Promise.resolve();
    var refs = places.map(function (p) { return p.ref; });
    return A.ready.then(function (client) {
      return client.from('posts')
        .select('place_ref,rating_environment,rating_food,rating_price,photos,body,author_name,created_at')
        .in('place_ref', refs)
        .order('created_at', { ascending: false })
        .limit(200);
    }).then(function (res) {
      if (res.error) throw res.error;
      var got = summarise(res.data || []);
      Object.keys(got).forEach(function (k) { state.community[k] = got[k]; });
      state.communityReady = true;
    }).catch(function (err) {
      // Most likely supabase/place_ref.sql has not been run yet. The page works without it.
      if (window.console) console.warn('Yumcha nearby: community data not available.', err && err.message);
    });
  }

  function communityHtml(p) {
    if (!state.communityReady) return '';
    var s = state.community[p.ref];
    if (!s) return '<p class="place-community place-empty">No community reviews yet. Been here? Share what it is like.</p>';
    var env = s.env / s.n, food = s.food / s.n, price = s.price / s.n;
    var avg = (env + food + price) / 3;
    var photos = s.photos.length
      ? '<ul class="place-photos">' + s.photos.map(function (x) {
          return '<li><img src="' + esc(A.url + '/storage/v1/object/public/' + BUCKET + '/' + x) + '" alt="Photo shared by the community" loading="lazy"></li>';
        }).join('') + '</ul>' : '';
    var quote = s.quote
      ? '<blockquote class="place-quote">&ldquo;' + esc(s.quote.text) + (s.quote.text.length >= 150 ? '&hellip;' : '') + '&rdquo; <cite>' + esc(s.quote.by) + '</cite></blockquote>' : '';
    return '<div class="place-community">' +
      '<p class="place-rating"><strong>' + avg.toFixed(1) + '</strong> / 5 from ' + s.n + (s.n === 1 ? ' review' : ' reviews') + '</p>' +
      '<dl class="post-ratings">' +
        '<div><dt>Environment</dt><dd>' + Y.starsHtml(Math.round(env)) + '</dd></div>' +
        '<div><dt>Food &amp; drinks</dt><dd>' + Y.starsHtml(Math.round(food)) + '</dd></div>' +
        '<div><dt>Price</dt><dd>' + Y.starsHtml(Math.round(price)) + '</dd></div>' +
      '</dl>' + photos + quote + '</div>';
  }

  // ------------------------------------------------------------------ rendering
  function mapsLink(p) { return 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng; }
  function directionsLink(p) { return 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lng; }
  function recommendLink(p) {
    return Y.root + 'community/?new=1&place=' + encodeURIComponent(p.name) +
      '&area=' + encodeURIComponent((p.address || '').slice(0, 80)) +
      '&maps=' + encodeURIComponent(mapsLink(p)) + '&ref=' + encodeURIComponent(p.ref);
  }

  function placeHtml(p, i) {
    var walk = walkText(p.km);
    var addr = p.address ? esc(p.address) : 'Address not listed';
    var actions = '<a class="btn btn-link" href="' + esc(directionsLink(p)) + '" target="_blank" rel="noopener noreferrer">Directions</a>';
    if (p.phone) actions += '<a class="btn btn-ghost btn-link" href="tel:' + esc(p.phone.tel) + '">Call ' + esc(p.phone.text) + '</a>';
    if (p.site) actions += '<a class="btn btn-ghost btn-link" href="' + esc(p.site.href) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(p.site.host) + '</a>';
    var extra = '<button type="button" class="link-btn" data-show="' + i + '">Show on map</button>';
    if (A && A.enabled) extra += '<a class="link-btn" href="' + esc(recommendLink(p)) + '">Recommend this place</a>';

    return '<li class="place' + (i === 0 ? ' is-nearest' : '') + '" id="p-' + i + '">' +
      (i === 0 ? '<p class="place-flag">Nearest to you</p>' : '') +
      '<div class="place-top"><div><h2>' + esc(p.name) + '</h2><p class="place-addr">' + addr + '</p></div>' +
        '<p class="place-dist"><strong>' + esc(formatDistance(p.km)) + '</strong>' + (walk ? '<span>' + walk + '</span>' : '') + '</p></div>' +
      (p.hours ? '<p class="place-line"><span>Hours</span> ' + esc(p.hours) + '</p>' : '') +
      (p.features.length ? '<ul class="tags">' + p.features.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '') +
      communityHtml(p) +
      '<div class="place-actions">' + actions + '</div>' +
      '<p class="place-extra">' + extra + '</p>' +
    '</li>';
  }

  function render() {
    var list = state.places;
    listEl.innerHTML = list.slice(0, shown).map(placeHtml).join('');
    moreBtn.hidden = list.length <= shown;
    state.lastDrawn = state.pos ? { lat: state.pos.lat, lng: state.pos.lng } : null;
  }

  function rank() {
    state.places.forEach(function (p) { p.km = distanceKm(state.pos, p); });
    state.places.sort(function (a, b) { return a.km - b.km; });
  }

  // ------------------------------------------------------------------ map
  var map = null, layer = null, youMarker = null, youCircle = null, mapLoading = null;

  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (mapLoading) return mapLoading;
    mapLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = Y.root + 'js/vendor/leaflet.js';
      s.onload = function () { window.L ? resolve() : reject(new Error('no Leaflet')); };
      s.onerror = function () { reject(new Error('could not load Leaflet')); };
      document.head.appendChild(s);
    }).catch(function (e) { mapLoading = null; throw e; });
    return mapLoading;
  }

  function drawMap(fit) {
    if (!map || !state.pos) return;
    layer.clearLayers();
    var pts = [[state.pos.lat, state.pos.lng]];
    state.places.slice(0, shown).forEach(function (p, i) {
      var icon = L.divIcon({
        className: 'pin-wrap', html: '<span class="pin' + (i === 0 ? ' pin-near' : '') + '">' + (i + 1) + '</span>',
        iconSize: [46, 30], iconAnchor: [23, 30], popupAnchor: [0, -30]
      });
      var pop = '<div class="pop"><span class="pop-name">' + esc(p.name) + '</span>' +
        '<p class="pop-line">' + esc(formatDistance(p.km)) + (walkText(p.km) ? ' &middot; ' + walkText(p.km) : '') + '</p>' +
        '<a class="pop-link" href="#p-' + i + '">See details</a></div>';
      L.marker([p.lat, p.lng], { icon: icon, title: p.name, keyboard: true, zIndexOffset: -i }).bindPopup(pop, { maxWidth: 240 }).addTo(layer);
      if (i < 12) pts.push([p.lat, p.lng]);
    });
    if (youMarker) map.removeLayer(youMarker);
    if (youCircle) map.removeLayer(youCircle);
    youMarker = L.circleMarker([state.pos.lat, state.pos.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#3b82f6', fillOpacity: 1 })
      .bindTooltip('You are here').addTo(map);
    if (state.pos.acc && state.pos.acc < 1000) {
      youCircle = L.circle([state.pos.lat, state.pos.lng], { radius: state.pos.acc, color: '#3b82f6', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map);
    }
    if (fit) map.fitBounds(pts, { padding: [36, 36], maxZoom: 17 });
  }

  function showMap(fit) {
    return loadLeaflet().then(function () {
      mapEl.hidden = false;
      if (!map) {
        map = L.map(mapEl).setView([state.pos.lat, state.pos.lng], 15);
        L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
        layer = L.layerGroup().addTo(map);
      }
      map.invalidateSize();
      drawMap(fit);
    }).catch(function (err) {
      mapEl.hidden = true;
      if (window.console) console.error('Yumcha nearby map:', err);
    });
  }

  listEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-show]');
    if (!b || !map) return;
    var p = state.places[Number(b.getAttribute('data-show'))];
    if (!p) return;
    map.setView([p.lat, p.lng], 17);
    layer.eachLayer(function (m) { if (m.getLatLng && Math.abs(m.getLatLng().lat - p.lat) < 1e-9 && Math.abs(m.getLatLng().lng - p.lng) < 1e-9) m.openPopup(); });
    mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ------------------------------------------------------------------ searching
  function search(fit) {
    if (!state.pos || state.searching) return Promise.resolve();
    state.searching = true;
    findBtn.disabled = true;
    var at = { lat: state.pos.lat, lng: state.pos.lng };
    setStatus('Looking for cafes around you...');
    return lookUp(at.lat, at.lng, state.radius).then(function (places) {
      state.center = at;
      state.places = places;
      if (!places.length) {
        listEl.innerHTML = ''; moreBtn.hidden = true; mapEl.hidden = true;
        setStatus('No cafes found within ' + (state.radius >= 1000 ? state.radius / 1000 + ' km' : state.radius + ' m') + '. Try a wider search.');
        return;
      }
      shown = SHOW;
      rank();
      return loadCommunity(state.places.slice(0, SHOW)).then(function () {
        render();
        setStatus(places.length + (places.length === 1 ? ' cafe' : ' cafes') + ' within ' +
          (state.radius >= 1000 ? state.radius / 1000 + ' km' : state.radius + ' m') + ', nearest first.' +
          (state.pos.acc > 300 ? ' Your location is only accurate to about ' + Math.round(state.pos.acc) + ' m.' : ''));
        return showMap(fit);
      });
    }).catch(function (err) {
      setStatus('The cafe map data is busy right now. Wait a moment and try again.');
      if (window.console) console.error('Yumcha nearby:', err);
    }).then(function () { state.searching = false; findBtn.disabled = false; });
  }

  function onPosition(pos, isFirst) {
    state.pos = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
    followBtn.hidden = false;
    if (isFirst || !state.center) return search(true);
    // Following: re-sort for free, and look up again only after moving a good way.
    var moved = state.lastDrawn ? distanceKm(state.lastDrawn, state.pos) * 1000 : Infinity;
    if (distanceKm(state.center, state.pos) * 1000 > state.radius * 0.4) { state.center = null; return search(false); }
    if (moved >= 25 && state.places.length) {
      rank(); render(); drawMap(false);
    }
  }

  function geoError(err) {
    findBtn.disabled = false;
    state.searching = false;
    if (err && err.code === 1) setStatus('Location is blocked. Allow it in your browser settings, then press the button again.');
    else if (err && err.code === 3) setStatus('Finding you took too long. Try again.');
    else setStatus('Could not work out where you are. Try again, ideally with Wi-Fi or GPS on.');
  }

  function locate() {
    if (!navigator.geolocation) return setStatus('Your browser does not support location.');
    if (window.isSecureContext === false) return setStatus('Location only works on a secure (https) page.');
    findBtn.disabled = true;
    setStatus('Finding you...');
    navigator.geolocation.getCurrentPosition(function (pos) { onPosition(pos, true); }, geoError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  function setFollowing(on) {
    state.following = on;
    followBtn.setAttribute('aria-pressed', String(on));
    followBtn.textContent = on ? 'Following you' : 'Follow me';
    if (on) {
      state.watchId = navigator.geolocation.watchPosition(function (pos) { onPosition(pos, false); }, function () {},
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    } else if (state.watchId != null) {
      navigator.geolocation.clearWatch(state.watchId);
      state.watchId = null;
    }
  }

  findBtn.addEventListener('click', locate);
  followBtn.addEventListener('click', function () { setFollowing(!state.following); });
  radiusSel.addEventListener('change', function () {
    state.radius = Number(radiusSel.value);
    if (state.pos) { state.center = null; search(true); }
  });
  moreBtn.addEventListener('click', function () { shown += SHOW; render(); drawMap(false); });
})();
