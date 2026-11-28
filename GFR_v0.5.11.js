// ==UserScript==
// @name         GFR - GeoFS Radio 0.5.1
// @namespace    geofs-radio
// @version      0.5.0
// @description  Geo-located radio for GeoFS with proximity auto-switch, genre filters, persistent favorites, and compact UI
// @author       GFR Contributors
// @match        *://*.geo-fs.com/*
// @match        *://geo-fs.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (document.getElementById('gfr-panel')) return;

    const API = 'https://de1.api.radio-browser.info/json/stations/search';
    const STORAGE_FAVS = 'gfr_favorites_v05';
    const STORAGE_PREFS = 'gfr_prefs_v05';

    const SEARCH_INTERVAL = 90000;      // Refresh station list every 90s in Auto mode
    const MOVEMENT_THRESHOLD = 12;    // New search every 12 km traveled
    const CROSSFADE_MS = 6000;        // 6-second crossfade
    const SWITCH_COOLDOWN = 35000;    // Minimum cooldown between auto-switches (35s)

    const CATEGORIES = [
        { id: 'all',   label: '🌐 All',   tags: [] },
        { id: 'music', label: '🎵 Music', tags: ['music', 'pop', 'rock', 'hits', 'dance', 'top 40'] },
        { id: 'talk',  label: '🗣️ Talk',  tags: ['news', 'talk', 'sport', 'information', 'public radio'] },
        { id: 'local', label: '📍 Local', tags: ['local', 'community', 'regional', 'city'] },
        { id: 'chill', label: '🌙 Chill', tags: ['chill', 'chillout', 'lounge', 'ambient', 'jazz', 'classical', 'easy listening'] },
        { id: 'retro', label: '📻 Retro', tags: ['70s', '80s', '90s', 'oldies', 'retro', 'classic hits', 'vintage'] }
    ];

    // Application state
    let position = null;
    let stations = [];
    let filteredStations = [];
    let currentStation = null;
    let autoMode = false;
    let lastSearchPosition = null;
    let lastSearchTime = 0;
    let lastSwitchTime = 0;
    let searching = false;
    let fading = false;
    let mode = 0; // 0: Large, 1: Compact, 2: Icon
    let activeCategory = 'all';
    let favorites = loadFavorites(); // Array of 5 slots (Station | null)

    // Dual-deck audio for crossfade
    const audioA = new Audio();
    const audioB = new Audio();
    audioA.preload = 'none';
    audioB.preload = 'none';
    audioA.volume = 0.8;
    audioB.volume = 0;

    let activeAudio = audioA;
    let standbyAudio = audioB;

    // --- STORAGE ---
    function loadFavorites() {
        try {
            const raw = localStorage.getItem(STORAGE_FAVS);
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length === 5) return parsed;
        } catch (e) {}
        return [null, null, null, null, null];
    }

    function saveFavorites() {
        try {
            localStorage.setItem(STORAGE_FAVS, JSON.stringify(favorites));
        } catch (e) {}
    }

    function loadPrefs() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_PREFS)) || {};
        } catch (e) {
            return {};
        }
    }

    function savePrefs() {
        try {
            localStorage.setItem(STORAGE_PREFS, JSON.stringify({
                volume: $('volume').value,
                radius: $('radius').value,
                category: activeCategory
            }));
        } catch (e) {}
    }

    // --- STYLES ---
    const style = document.createElement('style');
    style.textContent = `
        #gfr-panel {
            position: fixed;
            right: 16px;
            bottom: 16px;
            width: 285px;
            z-index: 2147483647;
            background: rgba(13, 27, 38, 0.95);
            backdrop-filter: blur(6px);
            color: #eaf6ff;
            border: 1px solid #3c657e;
            border-radius: 10px;
            font: 11.5px/1.35 system-ui, -apple-system, sans-serif;
            box-shadow: 0 6px 24px rgba(0,0,0,0.65);
            user-select: none;
            overflow: hidden;
            transition: width 0.15s ease, border-radius 0.15s ease;
        }
        #gfr-panel * { box-sizing: border-box; }
        #gfr-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 6px 9px;
            background: #173246;
            border-bottom: 1px solid #2e536b;
            cursor: move;
        }
        #gfr-header strong { font-size: 12px; letter-spacing: 0.3px; color: #7cd4ff; }
        .gfr-btn {
            background: #21435a;
            color: #e6f4ff;
            border: 1px solid #3c6885;
            border-radius: 5px;
            padding: 3px 6px;
            font-size: 11px;
            cursor: pointer;
            transition: background 0.12s;
        }
        .gfr-btn:hover { background: #2d5977; }
        .gfr-btn.active { background: #1e7e56; border-color: #36b882; color: #fff; font-weight: 600; }
        .gfr-btn.cat-active { background: #286994; border-color: #63b8ee; color: #fff; font-weight: 600; }
        #gfr-body { padding: 7px 9px; }
        .gfr-row { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; }
        #gfr-coords {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10.5px;
            color: #9ee0ff;
            background: #0b1822;
            padding: 3px 6px;
            border-radius: 4px;
            border: 1px solid #233f52;
            display: flex;
            justify-content: space-between;
            margin-bottom: 6px;
        }
        #gfr-now-box {
            background: #162e3f;
            border: 1px solid #305770;
            border-radius: 6px;
            padding: 6px;
            margin-bottom: 6px;
        }
        #gfr-now-title {
            font-weight: 700;
            font-size: 12px;
            color: #ffffff;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #gfr-now-meta {
            font-size: 10.5px;
            color: #a8cde0;
            margin-top: 2px;
            display: flex;
            justify-content: space-between;
        }
        #gfr-prox-bar-wrap {
            height: 4px;
            background: #0b1822;
            border-radius: 2px;
            margin-top: 4px;
            overflow: hidden;
        }
        #gfr-prox-bar {
            height: 100%;
            width: 0%;
            background: linear-gradient(90deg, #2ecc71, #f1c40f, #e74c3c);
            transition: width 0.4s ease;
        }
        #gfr-status {
            font-size: 10.5px;
            color: #8fb8ce;
            margin-bottom: 6px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .gfr-cats {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 3px;
            margin-bottom: 6px;
        }
        .gfr-cats .gfr-btn { padding: 3px 2px; font-size: 10.5px; text-align: center; }
        .gfr-favs {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 3px;
            margin-bottom: 6px;
        }
        .gfr-fav-slot {
            position: relative;
            background: #142938;
            border: 1px dashed #375c73;
            border-radius: 5px;
            padding: 3px 2px;
            text-align: center;
            cursor: pointer;
            font-size: 10px;
            overflow: hidden;
        }
        .gfr-fav-slot.filled {
            border-style: solid;
            border-color: #d4a017;
            background: #23333d;
        }
        .gfr-fav-slot:hover { background: #23465e; }
        .gfr-fav-name {
            display: block;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            font-size: 9.5px;
            color: #ffe89e;
        }
        .gfr-fav-del {
            position: absolute;
            top: 0;
            right: 1px;
            font-size: 9px;
            color: #ff8a8a;
            line-height: 1;
            padding: 1px 2px;
        }
        #gfr-stations {
            max-height: 145px;
            overflow-y: auto;
            border: 1px solid #26465c;
            border-radius: 6px;
            background: #0d1d29;
            padding: 2px 4px;
        }
        .gfr-st-item {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 4px 3px;
            border-bottom: 1px solid #1c3547;
            gap: 4px;
        }
        .gfr-st-item:last-child { border-bottom: none; }
        .gfr-st-info { min-width: 0; flex: 1; }
        .gfr-st-name {
            font-weight: 600;
            font-size: 11px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .gfr-st-sub { font-size: 9.8px; color: #90b4c9; }
        #gfr-icon-btn {
            display: none;
            width: 44px;
            height: 44px;
            align-items: center;
            justify-content: center;
            font-size: 20px;
            cursor: pointer;
            background: radial-gradient(circle at 30% 30%, #23506e, #102433);
        }
        select.gfr-select {
            background: #173246;
            color: #eaf6ff;
            border: 1px solid #3c6885;
            border-radius: 5px;
            padding: 2px 4px;
            font-size: 11px;
        }
        input[type=range].gfr-slider {
            accent-color: #4db8ff;
            height: 4px;
            cursor: pointer;
        }
    `;
    document.head.appendChild(style);

    // --- DOM STRUCTURE ---
    const panel = document.createElement('div');
    panel.id = 'gfr-panel';

    panel.innerHTML = `
        <div id="gfr-header" title="Drag panel">
            <strong>✈️ GFR <span style="font-weight:400;font-size:10px;color:#99c7e0">v0.5.0</span></strong>
            <div style="display:flex;gap:3px">
                <button id="gfr-btn-compact" class="gfr-btn" title="Compact Mode">▬</button>
                <button id="gfr-btn-icon" class="gfr-btn" title="Minimize to Icon">●</button>
            </div>
        </div>

        <div id="gfr-body">
            <!-- Coordinates always visible in Large and Compact modes -->
            <div id="gfr-coords">
                <span id="gfr-latlon">📍 Waiting for GeoFS...</span>
                <span id="gfr-hdg" style="color:#69b3d6">HDG ---°</span>
            </div>

            <!-- Now Playing box always visible in Large and Compact modes -->
            <div id="gfr-now-box">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                    <div id="gfr-now-title">No station playing</div>
                    <button id="gfr-save-cur" class="gfr-btn" title="Save current station to Favorites" style="padding:1px 5px;font-size:10px">★ Save</button>
                </div>
                <div id="gfr-now-meta">
                    <span id="gfr-now-dist">Dist: -- km</span>
                    <span id="gfr-now-switch">Switch: --</span>
                </div>
                <div id="gfr-prox-bar-wrap" title="Auto-switch proximity indicator">
                    <div id="gfr-prox-bar"></div>
                </div>
            </div>

            <!-- Main controls always visible in Large and Compact modes -->
            <div class="gfr-row">
                <button id="gfr-play" class="gfr-btn" style="flex:1">▶ / ❚❚</button>
                <button id="gfr-auto" class="gfr-btn" style="flex:1.2">🔄 Auto OFF</button>
                <button id="gfr-nearest" class="gfr-btn" title="Tune nearest station">🎧 Nearest</button>
            </div>

            <div class="gfr-row" style="margin-bottom:5px">
                <span style="font-size:11px">🔊</span>
                <input id="gfr-volume" class="gfr-slider" type="range" min="0" max="1" step="0.05" value="0.8" style="flex:1">
                <span id="gfr-vol-txt" style="font-size:10px;width:28px;text-align:right">80%</span>
            </div>

            <!-- 5 Favorite Slots (visible in Large and Compact modes) -->
            <div id="gfr-favs" class="gfr-favs"></div>

            <!-- Expanded section (Large mode only) -->
            <div id="gfr-large-only">
                <div id="gfr-status">Ready. Enable Auto or search stations.</div>

                <div class="gfr-cats" id="gfr-cats"></div>

                <div class="gfr-row">
                    <select id="gfr-radius" class="gfr-select" title="Max search and switch radius">
                        <option value="25">Radius 25 km</option>
                        <option value="50">Radius 50 km</option>
                        <option value="100" selected>Radius 100 km</option>
                        <option value="200">Radius 200 km</option>
                        <option value="350">Radius 350 km</option>
                    </select>
                    <input id="gfr-query" type="text" placeholder="Name or tag..." style="
                        flex:1;background:#0d1d29;color:#eaf6ff;border:1px solid #3c6885;
                        border-radius:5px;padding:2px 6px;font-size:11px;min-width:0">
                    <button id="gfr-search" class="gfr-btn" title="Search stations">🔎</button>
                </div>

                <div id="gfr-stations">
                    <div style="padding:8px;text-align:center;color:#7fa3b8">Press 🔎 or Auto to search</div>
                </div>
            </div>
        </div>

        <!-- Standalone Icon Mode -->
        <div id="gfr-icon-btn" title="Click to open GFR (drag to move)">📻</div>
    `;

    document.body.appendChild(panel);
    const $ = id => panel.querySelector('#gfr-' + id);

    // Initialize saved preferences
    const savedPrefs = loadPrefs();
    if (savedPrefs.volume) {
        $('volume').value = savedPrefs.volume;
        $('vol-txt').textContent = Math.round(savedPrefs.volume * 100) + '%';
        activeAudio.volume = Number(savedPrefs.volume);
    }
    if (savedPrefs.radius) $('radius').value = savedPrefs.radius;
    if (savedPrefs.category) activeCategory = savedPrefs.category;

    // --- UTILITIES ---
    function setStatus(text) {
        $('status').textContent = text;
    }

    function escapeHtml(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function distanceKm(lat1, lon1, lat2, lon2) {
        const rad = n => n * Math.PI / 180;
        const R = 6371;
        const dLat = rad(lat2 - lat1);
        const dLon = rad(lon2 - lon1);
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(a));
    }

    function stationDistance(s) {
        if (!position || !s || !Number.isFinite(Number(s.geo_lat)) || !Number.isFinite(Number(s.geo_long))) {
            return Infinity;
        }
        return distanceKm(position.lat, position.lon, Number(s.geo_lat), Number(s.geo_long));
    }

    // --- AUTO-SWITCH PROXIMITY INDICATOR ---
    function updateProximityUI() {
        const radius = Number($('radius').value);

        if (!currentStation) {
            $('now-dist').textContent = 'Dist: -- km';
            $('now-switch').textContent = autoMode ? 'Auto standby' : 'Manual';
            $('prox-bar').style.width = '0%';
            return;
        }

        const dist = stationDistance(currentStation);
        if (!Number.isFinite(dist)) {
            $('now-dist').textContent = 'Dist: n/a (Global stream)';
            $('now-switch').textContent = autoMode ? 'No GPS switch' : 'Manual';
            $('prox-bar').style.width = '0%';
            return;
        }

        $('now-dist').textContent = `Dist: ${dist.toFixed(1)} / ${radius} km`;

        if (!autoMode) {
            $('now-switch').textContent = 'Auto OFF';
            $('prox-bar').style.width = Math.min(100, (dist / radius) * 100) + '%';
            return;
        }

        const bestCandidate = filteredStations.find(s => s.stationuuid !== currentStation.stationuuid && Number.isFinite(s.distance));
        let ratio = dist / radius;
        let reasonText = `Drop at ${radius} km`;

        if (bestCandidate && bestCandidate.distance < dist) {
            const diff = dist - bestCandidate.distance;
            const betterRatio = Math.min(1, (diff / Math.max(15, dist * 0.55)));
            if (betterRatio > ratio) {
                ratio = betterRatio;
                reasonText = `Closer: ${bestCandidate.distance.toFixed(0)} km`;
            }
        }

        const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
        $('prox-bar').style.width = pct + '%';

        if (fading) {
            $('now-switch').textContent = '🔄 Crossfading...';
        } else if (pct >= 85) {
            $('now-switch').textContent = `⚠️ Switch soon (${pct}%)`;
        } else {
            $('now-switch').textContent = `${reasonText} (${pct}%)`;
        }
    }

    // --- GEOFS POSITION READER ---
    function readPosition() {
        try {
            const inst = window.geofs?.aircraft?.instance;
            const lla = inst?.llaLocation;

            if (lla && Number.isFinite(lla[0]) && Number.isFinite(lla[1])) {
                position = {
                    lat: Number(lla[0]),
                    lon: Number(lla[1])
                };

                const hdg = inst?.htr?.[0];
                $('latlon').textContent = `📍 ${position.lat.toFixed(4)}, ${position.lon.toFixed(4)}`;
                $('hdg').textContent = Number.isFinite(hdg) ? `HDG ${Math.round((hdg % 360 + 360) % 360)}°` : 'HDG ---°';

                if (stations.length) {
                    stations.forEach(s => { s.distance = stationDistance(s); });
                    stations.sort((a, b) => a.distance - b.distance);
                    applyCategoryFilter(false);
                }

                updateProximityUI();
                evaluateAutoSwitch();
                return;
            }
        } catch (e) {}

        $('latlon').textContent = '📍 Waiting for GeoFS...';
    }

    // --- CATEGORY FILTERS ---
    function renderCategories() {
        $('cats').innerHTML = CATEGORIES.map(c => `
            <button class="gfr-btn ${activeCategory === c.id ? 'cat-active' : ''}" data-cat="${c.id}">
                ${c.label}
            </button>
        `).join('');

        $('cats').querySelectorAll('button[data-cat]').forEach(btn => {
            btn.onclick = () => {
                activeCategory = btn.dataset.cat;
                savePrefs();
                renderCategories();
                if (position) {
                    searchStations();
                } else {
                    applyCategoryFilter(true);
                }
            };
        });
    }

    function matchesCategory(station, catId) {
        if (catId === 'all') return true;
        const cat = CATEGORIES.find(c => c.id === catId);
        if (!cat) return true;
        const hay = `${station.name || ''} ${station.tags || ''}`.toLowerCase();
        return cat.tags.some(t => hay.includes(t));
    }

    function applyCategoryFilter(reRender = true) {
        const textFilter = ($('query')?.value || '').trim().toLowerCase();

        filteredStations = stations.filter(s => {
            const catOk = matchesCategory(s, activeCategory);
            const txtOk = !textFilter ||
                (s.name || '').toLowerCase().includes(textFilter) ||
                (s.tags || '').toLowerCase().includes(textFilter) ||
                (s.country || '').toLowerCase().includes(textFilter);
            return catOk && txtOk;
        });

        if (!filteredStations.length && stations.length && activeCategory !== 'all') {
            filteredStations = stations.slice();
        }

        if (reRender) renderStations();
    }

    // --- STATION SEARCH ---
    async function searchStations() {
        if (!position || searching) return;

        searching = true;
        const radius = Number($('radius').value);
        const userQuery = ($('query').value || '').trim();
        const searchPos = { lat: position.lat, lon: position.lon };

        setStatus(`Searching (${activeCategory.toUpperCase()}) within ${radius} km...`);

        const params = new URLSearchParams({
            geo_lat: String(position.lat),
            geo_long: String(position.lon),
            geo_distance: String(radius * 1000),
            hidebroken: 'true',
            limit: '120',
            order: 'clickcount',
            reverse: 'true'
        });

        if (userQuery) {
            params.set('name', userQuery);
        } else if (activeCategory !== 'all') {
            const cat = CATEGORIES.find(c => c.id === activeCategory);
            if (cat && cat.tags.length) {
                params.set('tagList', cat.tags.slice(0, 3).join(','));
            }
        }

        try {
            let response = await fetch(API + '?' + params);
            if (!response.ok) throw new Error('API ' + response.status);
            let data = await response.json();

            if ((!data || data.length < 3) && params.has('tagList')) {
                params.delete('tagList');
                response = await fetch(API + '?' + params);
                if (response.ok) data = await response.json();
            }

            stations = (data || [])
                .filter(s => s.url_resolved || s.url)
                .map(s => ({ ...s, distance: stationDistance(s) }))
                .sort((a, b) => a.distance - b.distance);

            lastSearchPosition = searchPos;
            lastSearchTime = Date.now();

            applyCategoryFilter(true);
            setStatus(`Found ${filteredStations.length} stations (${radius} km).`);
            updateProximityUI();

            if (autoMode) evaluateAutoSwitch();
        } catch (e) {
            setStatus('Search error: ' + e.message);
        } finally {
            searching = false;
        }
    }

    function renderStations() {
        if (!filteredStations.length) {
            $('stations').innerHTML = `<div style="padding:8px;text-align:center;color:#7fa3b8">No stations found in range.</div>`;
            return;
        }

        $('stations').innerHTML = filteredStations.slice(0, 25).map((s, i) => {
            const isPlaying = currentStation && currentStation.stationuuid === s.stationuuid;
            const distStr = Number.isFinite(s.distance) ? `${s.distance.toFixed(1)} km` : 'n/a';
            const tagPreview = (s.tags || '').split(',').slice(0, 2).filter(Boolean).join(', ');
            return `
                <div class="gfr-st-item" style="${isPlaying ? 'background:#19394f;' : ''}">
                    <div class="gfr-st-info">
                        <div class="gfr-st-name" title="${escapeHtml(s.name)}">
                            ${isPlaying ? '🔊 ' : ''}${escapeHtml(s.name || 'Radio')}
                        </div>
                        <div class="gfr-st-sub">
                            📍 ${distStr} · ${escapeHtml(s.countrycode || s.country || '')} ${tagPreview ? '· ' + escapeHtml(tagPreview) : ''}
                        </div>
                    </div>
                    <button class="gfr-btn" data-play-idx="${i}" title="Play">▶</button>
                </div>
            `;
        }).join('');

        $('stations').querySelectorAll('button[data-play-idx]').forEach(btn => {
            btn.onclick = () => playStation(filteredStations[Number(btn.dataset.playIdx)]);
        });
    }

    // --- AUDIO & CROSSFADE ---
    function audioStarted() {
        return !activeAudio.paused && !!activeAudio.src;
    }

    function setCurrentStationUI(s) {
        currentStation = s;
        $('now-title').textContent = s ? (s.name || 'Radio') : 'No station playing';
        updateProximityUI();
        renderStations();
    }

    function playStation(s) {
        if (!s) return;
        const url = s.url_resolved || s.url;
        if (!url) return;

        if (audioStarted() && currentStation?.stationuuid !== s.stationuuid) {
            switchStation(s, true);
        } else {
            setCurrentStationUI(s);
            activeAudio.src = url;
            activeAudio.volume = Number($('volume').value);
            activeAudio.play()
                .then(() => setStatus('Playing: ' + s.name))
                .catch(() => setStatus('Press Play to start stream.'));
        }
    }

    function switchStation(s, manual = false) {
        if (!s || fading) return;
        if (!manual && Date.now() - lastSwitchTime < SWITCH_COOLDOWN) return;

        const url = s.url_resolved || s.url;
        if (!url || url === activeAudio.src) return;

        fading = true;
        lastSwitchTime = Date.now();
        updateProximityUI();

        const oldAudio = activeAudio;
        const newAudio = standbyAudio;
        const targetVolume = Number($('volume').value);

        newAudio.src = url;
        newAudio.volume = 0;
        setStatus(`Crossfading to ${s.name}...`);

        newAudio.play().then(() => {
            const steps = 30;
            const stepTime = CROSSFADE_MS / steps;
            let step = 0;

            const timer = setInterval(() => {
                step++;
                const t = Math.min(step / steps, 1);
                oldAudio.volume = targetVolume * (1 - t);
                newAudio.volume = targetVolume * t;

                if (step >= steps) {
                    clearInterval(timer);
                    oldAudio.pause();
                    oldAudio.src = '';

                    activeAudio = newAudio;
                    standbyAudio = oldAudio;

                    fading = false;
                    setCurrentStationUI(s);
                    setStatus(`Playing: ${s.name}`);
                }
            }, stepTime);
        }).catch(() => {
            newAudio.src = '';
            fading = false;
            updateProximityUI();
            setStatus('Stream unavailable, keeping current station.');
        });
    }

    // --- AUTO-SWITCH LOGIC ---
    function evaluateAutoSwitch() {
        if (!autoMode || !position) return;

        const moved = lastSearchPosition
            ? distanceKm(lastSearchPosition.lat, lastSearchPosition.lon, position.lat, position.lon)
            : Infinity;

        if (!lastSearchPosition || moved >= MOVEMENT_THRESHOLD || Date.now() - lastSearchTime >= SEARCH_INTERVAL) {
            searchStations();
            return;
        }

        if (!filteredStations.length || fading) return;

        if (!currentStation || !audioStarted()) {
            playStation(filteredStations[0]);
            return;
        }

        const radius = Number($('radius').value);
        const curDist = stationDistance(currentStation);
        const bestCandidate = filteredStations.find(s => s.stationuuid !== currentStation.stationuuid);

        if (!bestCandidate) return;

        const outOfRange = Number.isFinite(curDist) && curDist > radius;
        const muchCloserAvailable = Number.isFinite(curDist) &&
            Number.isFinite(bestCandidate.distance) &&
            bestCandidate.distance < curDist * 0.45 &&
            (curDist - bestCandidate.distance) >= 10;

        if (outOfRange || muchCloserAvailable) {
            switchStation(bestCandidate, false);
        }
    }

    // --- 5 PERSISTENT FAVORITE SLOTS ---
    function renderFavorites() {
        $('favs').innerHTML = favorites.map((fav, idx) => {
            if (!fav) {
                return `
                    <div class="gfr-fav-slot" data-fav-idx="${idx}" title="Slot ${idx + 1} empty: click to save current station">
                        <span style="color:#6d93ab">☆ ${idx + 1}</span>
                    </div>
                `;
            }
            return `
                <div class="gfr-fav-slot filled" data-fav-idx="${idx}" title="Play ${escapeHtml(fav.name)} (× to clear)">
                    <span class="gfr-fav-del" data-fav-del="${idx}" title="Clear slot">×</span>
                    <span class="gfr-fav-name">★ ${escapeHtml(fav.name)}</span>
                </div>
            `;
        }).join('');

        $('favs').querySelectorAll('.gfr-fav-slot').forEach(el => {
            el.onclick = e => {
                const delIdx = e.target.dataset?.favDel;
                if (delIdx !== undefined) {
                    e.stopPropagation();
                    favorites[Number(delIdx)] = null;
                    saveFavorites();
                    renderFavorites();
                    setStatus(`Cleared favorite slot ${Number(delIdx) + 1}.`);
                    return;
                }

                const idx = Number(el.dataset.favIdx);
                const slot = favorites[idx];
                if (slot) {
                    playStation(slot);
                } else if (currentStation) {
                    favorites[idx] = {
                        stationuuid: currentStation.stationuuid,
                        name: currentStation.name,
                        url: currentStation.url,
                        url_resolved: currentStation.url_resolved,
                        country: currentStation.country,
                        countrycode: currentStation.countrycode,
                        tags: currentStation.tags,
                        geo_lat: currentStation.geo_lat,
                        geo_long: currentStation.geo_long
                    };
                    saveFavorites();
                    renderFavorites();
                    setStatus(`Saved "${currentStation.name}" to slot ${idx + 1}.`);
                } else {
                    setStatus('Play a station first to save it to favorites.');
                }
            };
        });
    }

    $('save-cur').onclick = () => {
        if (!currentStation) {
            setStatus('No station playing to save.');
            return;
        }
        let idx = favorites.findIndex(f => !f);
        if (idx === -1) idx = 4;

        favorites[idx] = {
            stationuuid: currentStation.stationuuid,
            name: currentStation.name,
            url: currentStation.url,
            url_resolved: currentStation.url_resolved,
            country: currentStation.country,
            countrycode: currentStation.countrycode,
            tags: currentStation.tags,
            geo_lat: currentStation.geo_lat,
            geo_long: currentStation.geo_long
        };
        saveFavorites();
        renderFavorites();
        setStatus(`Saved favorite to slot ${idx + 1}.`);
    };

    // --- CONTROLS EVENTS ---
    $('play').onclick = () => {
        if (!activeAudio.src && filteredStations.length) {
            playStation(filteredStations[0]);
            return;
        }
        if (activeAudio.paused) {
            activeAudio.play().catch(() => setStatus('Unable to start stream.'));
        } else {
            activeAudio.pause();
            setStatus('Paused.');
        }
    };

    $('auto').onclick = () => {
        autoMode = !autoMode;
        $('auto').textContent = autoMode ? '🔄 Auto ON' : '🔄 Auto OFF';
        $('auto').classList.toggle('active', autoMode);

        if (autoMode) {
            setStatus('Auto ON: switching by proximity.');
            searchStations();
        } else {
            setStatus('Auto OFF.');
        }
        updateProximityUI();
    };

    $('nearest').onclick = () => {
        if (!filteredStations.length) {
            searchStations();
            return;
        }
        playStation(filteredStations[0]);
    };

    $('search').onclick = searchStations;
    $('query').onkeydown = e => { if (e.key === 'Enter') searchStations(); };
    $('query').oninput = () => applyCategoryFilter(true);

    $('radius').onchange = () => {
        savePrefs();
        updateProximityUI();
        if (autoMode || position) searchStations();
    };

    $('volume').oninput = () => {
        const v = Number($('volume').value);
        $('vol-txt').textContent = Math.round(v * 100) + '%';
        activeAudio.volume = v;
        if (!fading) standbyAudio.volume = 0;
        savePrefs();
    };

    // --- VIEW MODES (LARGE / COMPACT / ICON) & VIEWPORT CLAMP ---
    function clampPanelToViewport() {
        const rect = panel.getBoundingClientRect();
        const maxLeft = Math.max(4, window.innerWidth - rect.width - 4);
        const maxTop = Math.max(4, window.innerHeight - rect.height - 4);

        const left = Math.min(Math.max(4, rect.left), maxLeft);
        const top = Math.min(Math.max(4, rect.top), maxTop);

        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
        panel.style.left = left + 'px';
        panel.style.top = top + 'px';
    }

    function setMode(newMode) {
        mode = newMode;

        const header = $('header');
        const body = $('body');
        const largeOnly = $('large-only');
        const iconBtn = $('icon-btn');

        if (mode === 0) {
            header.style.display = 'flex';
            body.style.display = 'block';
            largeOnly.style.display = 'block';
            iconBtn.style.display = 'none';
            panel.style.width = '285px';
            panel.style.borderRadius = '10px';
            $('btn-compact').textContent = '▬';
            $('btn-compact').title = 'Compact Mode';
        } else if (mode === 1) {
            header.style.display = 'flex';
            body.style.display = 'block';
            largeOnly.style.display = 'none';
            iconBtn.style.display = 'none';
            panel.style.width = '230px';
            panel.style.borderRadius = '10px';
            $('btn-compact').textContent = '▢';
            $('btn-compact').title = 'Large Mode';
        } else {
            header.style.display = 'none';
            body.style.display = 'none';
            iconBtn.style.display = 'flex';
            panel.style.width = '46px';
            panel.style.borderRadius = '50%';
        }

        requestAnimationFrame(clampPanelToViewport);
    }

    $('btn-compact').onclick = () => setMode(mode === 1 ? 0 : 1);
    $('btn-icon').onclick = () => setMode(2);

    // --- DRAGGING WITH VIEWPORT PROTECTION ---
    function makeDraggable(handleEl, onClickWithoutDrag) {
        let dragging = false;
        let moved = false;
        let startX = 0, startY = 0, startLeft = 0, startTop = 0;

        handleEl.addEventListener('pointerdown', e => {
            if (e.target.closest('button')) return;

            dragging = true;
            moved = false;

            const rect = panel.getBoundingClientRect();
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
            panel.style.left = rect.left + 'px';
            panel.style.top = rect.top + 'px';

            startX = e.clientX;
            startY = e.clientY;
            startLeft = rect.left;
            startTop = rect.top;

            handleEl.setPointerCapture(e.pointerId);
        });

        handleEl.addEventListener('pointermove', e => {
            if (!dragging) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;

            const rect = panel.getBoundingClientRect();
            const maxLeft = Math.max(4, window.innerWidth - rect.width - 4);
            const maxTop = Math.max(4, window.innerHeight - rect.height - 4);

            const nextLeft = Math.min(Math.max(4, startLeft + dx), maxLeft);
            const nextTop = Math.min(Math.max(4, startTop + dy), maxTop);

            panel.style.left = nextLeft + 'px';
            panel.style.top = nextTop + 'px';
        });

        const endDrag = () => {
            if (!dragging) return;
            dragging = false;
            if (!moved && typeof onClickWithoutDrag === 'function') {
                onClickWithoutDrag();
            }
        };

        handleEl.addEventListener('pointerup', endDrag);
        handleEl.addEventListener('pointercancel', () => { dragging = false; });
    }

    makeDraggable($('header'), null);
    makeDraggable($('icon-btn'), () => setMode(0));

    window.addEventListener('resize', clampPanelToViewport);

    // --- STARTUP ---
    renderCategories();
    renderFavorites();
    setInterval(readPosition, 5000);
    readPosition();
})();