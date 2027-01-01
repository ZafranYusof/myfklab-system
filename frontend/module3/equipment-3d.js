/* ============================================================
   EQUIPMENT 3D PREVIEW
   Self-authored low-poly GLB per equipment item, rendered with
   <model-viewer> (already loaded for the landing hero).
   - one shared viewer instance (no context per card = cheap on mobile)
   - model is fetched only when the user opens the modal (lazy)
   - falls back to the existing photograph when the model is absent
   ============================================================ */
(function () {
  'use strict';

  /* name -> {file, credit} — assets built by scripts/build_equipment_glb.py */
  var MODELS = {
    'Arduino Uno Kit': {
      file: '/assets/equipment/arduino-uno.glb',
      photo: 'assets/equipment/arduino.webp',
      spec: 'Microcontroller board',
      tri: '156',
      orbit: '34deg 66deg 0.135m',
      target: '0m 0.004m 0m'
    },
    'Digital Multimeter': {
      file: '/assets/equipment/digital-multimeter.glb',
      photo: 'assets/equipment/multimeter.webp',
      spec: 'Measurement instrument',
      tri: '376',
      orbit: '26deg 66deg 0.34m',
      target: '0m 0.0m 0m'
    },
    'Raspberry Pi 4 Kit': {
      file: '/assets/equipment/raspberry-pi-4.gltf',
      format: 'glTF',
      photo: 'assets/equipment/raspberry.webp',
      spec: 'Single-board computer',
      tri: '264',
      orbit: '34deg 64deg 0.165m',
      target: '0m 0.004m 0m'
    }
  };

  /* follow the site's own motion toggle: motion.js paints data-mx on <html>.
     'full' = animate, 'off' = static, 'auto' = follow the OS setting.
     This matters because Windows often reports reduce=true even when the
     visitor never asked for less motion. */
  function motionOff() {
    var mode = document.documentElement.getAttribute('data-mx');
    if (mode === 'full') return false;
    if (mode === 'off') return true;
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* 'SCROLL TO ZOOM' is wrong on a phone where zoom is a pinch */
  function hintText() {
    var touch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      ('ontouchstart' in window);
    return touch ? 'DRAG TO ROTATE \u00b7 PINCH TO ZOOM' : 'DRAG TO ROTATE \u00b7 SCROLL TO ZOOM';
  }

  function esc(s) {
    return (typeof window.esc === 'function')
      ? window.esc(s)
      : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
  }

  /* button rendered inside the equipment card (module3.js calls this) */
  window.equipment3dButton = function (item) {
    if (!item || !MODELS[item.name]) return '';
    return '<button class="btn alt equipment-3d-btn" type="button" ' +
      'onclick="openEquipment3D(' + JSON.stringify(item.name).replace(/"/g, '&quot;') + ')" ' +
      'aria-label="Inspect ' + esc(item.name) + ' in 3D">Inspect 3D</button>';
  };

  window.openEquipment3D = function (name) {
    var model = MODELS[name];
    if (!model) return;
    var modal = ensureModal();
    var viewer = modal.querySelector('model-viewer');
    var title = modal.querySelector('#eq3dTitle');
    var meta = modal.querySelector('#eq3dMeta');
    var photo = modal.querySelector('#eq3dPhoto');

    title.textContent = name;
    meta.textContent = model.spec + ' · ' + model.tri + ' tris · ' + (model.format || 'GLB');
    photo.src = model.photo;
    photo.alt = name;

    /* lazy: source is only attached the first time this item is opened */
    var calm = motionOff();

    if (viewer.dataset.equipment !== name) {
      viewer.dataset.equipment = name;
      viewer.setAttribute('src', model.file);
      viewer.setAttribute('alt', 'Interactive 3D model of ' + name);
    }
    var stg = modal.querySelector('.eq3d-stage');
    stg.classList.remove('eq3d-fallback');
    stg.style.backgroundImage = '';
    var hnt = stg.querySelector('.eq3d-hint');
    if (hnt) hnt.textContent = hintText();
    /* per-model framing: each asset has its own real-world size, so the
       camera distance and target are set from the item, not hardcoded */
    viewer.setAttribute('camera-orbit', model.orbit);
    viewer.setAttribute('camera-target', model.target);
    /* reduced-motion: keep the model static, the user can still drag it */
    if (calm) viewer.removeAttribute('auto-rotate');
    else viewer.setAttribute('auto-rotate', '');

    viewer.onerror = function () {
      var stage = modal.querySelector('.eq3d-stage');
      stage.classList.add('eq3d-fallback');
      stage.style.backgroundImage = 'url("' + model.photo + '")';
      var hint = stage.querySelector('.eq3d-hint');
      if (hint) hint.textContent = 'MODEL UNAVAILABLE · SHOWING PHOTOGRAPH';
    };
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.documentElement.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
  };

  window.closeEquipment3D = function () {
    var modal = document.getElementById('equipment3dModal');
    if (!modal) return;
    var v = modal.querySelector('model-viewer');
    if (v) v.removeAttribute('auto-rotate');   /* stops the spin, no wasted frames */
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.documentElement.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  };

  function onKey(e) {
    if (e.key === 'Escape') window.closeEquipment3D();
  }

  function ensureModal() {
    var modal = document.getElementById('equipment3dModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.className = 'qr-modal equipment-3d-modal';
    modal.id = 'equipment3dModal';
    modal.setAttribute('aria-hidden', 'true');
    /* static skeleton only — no user data is interpolated into this string */
    modal.innerHTML =
      '<div class="eq3d-box" role="dialog" aria-modal="true" aria-labelledby="eq3dTitle">' +
        '<button class="close-btn" type="button" onclick="closeEquipment3D()" aria-label="Close 3D preview">&times;</button>' +
        '<div class="eyebrow">Equipment 3D</div>' +
        '<h2 id="eq3dTitle">Equipment</h2>' +
        '<div class="eq3d-stage">' +
          '<model-viewer camera-controls auto-rotate rotation-per-second="18deg" ' +
            'camera-orbit="34deg 66deg 0.14m" camera-target="0m 0.004m 0m" ' +
            'field-of-view="30deg" shadow-intensity="0.5" exposure="1.05" ' +
            'min-camera-orbit="auto auto 0.08m" max-camera-orbit="auto auto 0.75m" ' +
            'interaction-prompt="none" loading="eager" reveal="auto"></model-viewer>' +
          '<span class="eq3d-hint">' + hintText() + '</span>' +
        '</div>' +
        '<div class="eq3d-foot">' +
          '<img id="eq3dPhoto" alt="" width="56" height="44" loading="lazy" decoding="async">' +
          '<div><span class="eq3d-meta" id="eq3dMeta"></span>' +
          '<small>Low-poly model built for this catalogue. Drag to inspect the shape before reserving.</small></div>' +
        '</div>' +
      '</div>';

    modal.addEventListener('click', function (e) {
      if (e.target === modal) window.closeEquipment3D();
    });

    document.body.appendChild(modal);
    return modal;
  }
})();
