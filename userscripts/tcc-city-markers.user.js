// ==UserScript==
// @name         Torn Command Center — City Drop Circles
// @namespace    https://github.com/MiguelArantes/torn-command-center
// @version      1.0.0
// @description  Draws visible circles around items already loaded by Torn on the City map. No extra requests and no automated pickup.
// @author       Torn Command Center
// @match        https://www.torn.com/city.php*
// @run-at       document-idle
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  const LAYER_NAME = 'tcc-city-drop-circles';
  const CIRCLE_STYLE = {
    radius: 23,
    color: '#ff4d4f',
    weight: 3,
    opacity: 1,
    fillColor: '#ff4d4f',
    fillOpacity: 0.07,
    interactive: false,
    bubblingMouseEvents: false,
    pane: 'tccCityDropPane'
  };

  let map = null;
  let model = null;
  let layer = null;
  let attempts = 0;
  let ready = false;

  function pageIsActivelyViewed() {
    return document.visibilityState === 'visible' && document.hasFocus();
  }

  function getCoordinates(item) {
    if (Array.isArray(item?.coordinates) && item.coordinates.length >= 2) {
      return [Number(item.coordinates[0]), Number(item.coordinates[1])];
    }
    if (item?.c && item.c.x != null && item.c.y != null) {
      return [Number(item.c.x), Number(item.c.y)];
    }
    return null;
  }

  function itemToLatLng(item) {
    const coordinates = getCoordinates(item);
    if (!coordinates || !coordinates.every(Number.isFinite)) return null;

    // Torn stores city-map coordinates at twice the map's internal scale.
    const point = mapOwner.getLPoint([coordinates[0] / 2, coordinates[1] / 2]);
    return window.L.CRS.EPSG3857.pointToLatLng(point, mapOwner.minZoom);
  }

  let mapOwner = null;

  function clearMarkers() {
    if (layer) layer.clearLayers();
  }

  function renderMarkers() {
    if (!ready || !pageIsActivelyViewed()) {
      clearMarkers();
      return;
    }

    const items = model.get('territoryUserItems') || [];
    clearMarkers();

    for (const item of items) {
      const latLng = itemToLatLng(item);
      if (!latLng) continue;
      window.L.circleMarker(latLng, CIRCLE_STYLE).addTo(layer);
    }

    console.info('[TCC City Markers] Rendered ' + layer.getLayers().length + ' item circle(s).');
  }

  function initialise() {
    if (!window.torn || !window.L || !window.torn.map?.lmap || !window.torn.model) {
      attempts += 1;
      if (attempts < 120) window.setTimeout(initialise, 500);
      else console.warn('[TCC City Markers] Torn map was not ready. Reload the City page to retry.');
      return;
    }

    mapOwner = window.torn.map;
    map = mapOwner.lmap;
    model = window.torn.model;

    if (!map.getPane('tccCityDropPane')) {
      map.createPane('tccCityDropPane');
      map.getPane('tccCityDropPane').style.zIndex = '650';
      map.getPane('tccCityDropPane').style.pointerEvents = 'none';
    }

    layer = window.L.layerGroup().addTo(map);
    ready = true;

    // Read only Torn's in-memory model on the City page currently being viewed.
    model.on('change:territoryUserItems', renderMarkers);
    model.on('change', renderMarkers);
    document.addEventListener('visibilitychange', renderMarkers);
    window.addEventListener('focus', renderMarkers);
    window.addEventListener('blur', renderMarkers);

    renderMarkers();
    console.info('[TCC City Markers] Active. No map requests or pickup actions are made.');
  }

  initialise();
})();
