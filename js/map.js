// Flat city-level view: a dark-styled Google Map that takes over from the globe
// once you zoom in far enough, plus a geocoder for city search.
// Only loads when config.MAPS_API_KEY is set.
/* global google */
const DARK = [
  { elementType: 'geometry', stylers: [{ color: '#0b0f0d' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8fa397' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#07090a' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#1d2622' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#2b3832' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#050706' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#3a4a42' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#0e1411' }] },
];
const PAPER = [
  { elementType: 'geometry', stylers: [{ color: '#f6f5f0' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#3b3b3b' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#f6f5f0' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#d9d7cf' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#e4e2da' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#111111' }] },
];

function loadScript(key) {
  return new Promise((resolve, reject) => {
    if (window.google && google.maps && google.maps.importLibrary) return resolve();
    window.__schlepMapsReady = resolve;
    window.gm_authFailure = () => reject(new Error('Google Maps rejected the API key'));
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__schlepMapsReady`;
    s.async = true; s.onerror = () => reject(new Error('Could not load Google Maps'));
    document.head.appendChild(s);
  });
}

export async function createMap(el, key, { onExit, onPick, exitZoom = 5 }) {
  await loadScript(key);
  const { Map } = await google.maps.importLibrary('maps');
  await google.maps.importLibrary('marker');
  const { Geocoder } = await google.maps.importLibrary('geocoding');
  const map = new Map(el, {
    center: { lat: 0, lng: 0 }, zoom: 6, minZoom: 3, styles: DARK, disableDefaultUI: true, zoomControl: false,
    gestureHandling: 'greedy', isFractionalZoomEnabled: true, backgroundColor: '#07090a', clickableIcons: false,
  });
  const geocoder = new Geocoder();
  let overlays = [], active = false, neon = '#39ff14', C = {};
  const colorOf = (k) => C[k] || neon;
  map.addListener('zoom_changed', () => { if (active && map.getZoom() < exitZoom) { const c = map.getCenter(); onExit([c.lng(), c.lat()], map.getZoom()); } });

  const api = {
    show(lngLat, zoom) { active = true; map.setOptions({ center: { lat: lngLat[1], lng: lngLat[0] }, zoom }); },
    hide() { active = false; },
    setTheme(name, neonColor, colors) { neon = neonColor; C = colors || {}; map.setOptions({ styles: name === 'paper' ? PAPER : DARK, backgroundColor: name === 'paper' ? '#f6f5f0' : '#07090a' }); },
    zoomBy(d) { map.setZoom(map.getZoom() + d); },
    inView(lngLat) { const b = map.getBounds(); return !!b && b.contains({ lat: lngLat[1], lng: lngLat[0] }); },
    center() { const c = map.getCenter(); return c ? [c.lng(), c.lat()] : null; },
    panTo(lngLat, zoom) { map.panTo({ lat: lngLat[1], lng: lngLat[0] }); if (zoom) map.setZoom(zoom); },
    setData(points, arcs) {
      overlays.forEach((o) => o.setMap(null)); overlays = [];
      for (const a of arcs) {
        overlays.push(new google.maps.Polyline({ map, geodesic: true, clickable: false, strokeColor: colorOf('dest'), strokeOpacity: a.strong ? 0.95 : 0.3, strokeWeight: a.strong ? (a.hot ? 3.5 : 2.5) : 1,
          path: [{ lat: a.from[1], lng: a.from[0] }, { lat: a.to[1], lng: a.to[0] }] }));
      }
      for (const p of points) {
        const home = p.kind === 'home';
        const m = new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, title: p.label || '', opacity: p.dim ? 0.3 : 1, zIndex: p.selected ? 5 : home ? 2 : 1,
          icon: { path: p.kind === 'pin' ? 'M -4 -4 H 4 V 4 H -4 Z' : p.kind === 'outpost' ? 'M 0 -5 L 5 0 L 0 5 L -5 0 Z' : google.maps.SymbolPath.CIRCLE, scale: p.kind === 'pin' ? 1.3 : p.kind === 'outpost' ? (p.selected ? 2.4 : 1.3) : (p.r || 4) + 2, fillColor: home ? colorOf('home') : p.selected ? colorOf(p.kind) : '#07090a', fillOpacity: 1, strokeColor: colorOf(p.kind), strokeWeight: 2 } });
        if (p.kind !== 'dest' || p.pick) m.addListener('click', () => onPick(p));
        if (home && p.rings) p.rings.forEach((ri, i) => overlays.push(new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, clickable: false, opacity: p.dim ? 0.3 : 0.9, zIndex: 1,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: (p.r || 4) + 6 + i * 3.5, fillOpacity: 0, strokeColor: (C.rings || [])[ri % 6] || neon, strokeWeight: 1.6 } })));
        overlays.push(m);
      }
    },
    // Businesses and landmarks ("ok's deli") via Places Text Search, biased toward `near`.
    // Needs "Places API (New)" enabled on the key; falls back to the geocoder if it isn't.
    async searchPlaces(q, near) {
      try {
        const { Place } = await google.maps.importLibrary('places');
        const req = { textQuery: q, fields: ['id', 'displayName', 'formattedAddress', 'location', 'addressComponents'], maxResultCount: 6 };
        if (near && isFinite(near.lat)) req.locationBias = { center: { lat: near.lat, lng: near.lng }, radius: 50000 };
        const { places } = await Place.searchByText(req);
        return (places || []).map((p) => {
          const c = (p.addressComponents || []).find((x) => x.types.includes('country'));
          return { placeId: p.id, name: p.displayName, label: `${p.displayName} · ${p.formattedAddress}`, cc: c ? c.shortText : '', lat: +p.location.lat().toFixed(5), lng: +p.location.lng().toFixed(5) };
        });
      } catch (e) {
        console.warn('Places search unavailable, using geocoder:', e.message);
        return api.geocode(q);
      }
    },
    // Phone and website for one picked place. Contact fields cost more, so they're fetched only on a pick.
    async placeContact(placeId) {
      if (!placeId) return {};
      try {
        const { Place } = await google.maps.importLibrary('places');
        const pl = new Place({ id: placeId });
        await pl.fetchFields({ fields: ['internationalPhoneNumber', 'nationalPhoneNumber', 'websiteURI'] });
        return { phone: pl.internationalPhoneNumber || pl.nationalPhoneNumber || '', website: pl.websiteURI || '' };
      } catch (e) { console.warn('Place contact unavailable:', e.message); return {}; }
    },
    async geocode(q) {
      const { results } = await geocoder.geocode({ address: q });
      return (results || []).slice(0, 5).map((r) => {
        const country = (r.address_components || []).find((c) => c.types.includes('country'));
        return { label: r.formatted_address, name: r.formatted_address.split(',')[0], cc: country ? country.short_name : '', lat: +r.geometry.location.lat().toFixed(4), lng: +r.geometry.location.lng().toFixed(4) };
      });
    },
  };
  return api;
}
