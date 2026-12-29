(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hero = document.getElementById("hero");
  var photo = hero.querySelector(".hero-photo");
  var nav = document.getElementById("nav");
  var progress = document.getElementById("progress");
  var day = document.getElementById("day");
  var detail = document.getElementById("detail");

  function boot(fn) { fn(); }

  boot(function grain() {
    var c = document.createElement("canvas");
    c.width = 140;
    c.height = 140;
    var g = c.getContext("2d");
    var img = g.createImageData(140, 140);
    for (var i = 0; i < img.data.length; i += 4) {
      var v = 180 + Math.random() * 75;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = Math.random() * 55;
    }
    g.putImageData(img, 0, 0);
    document.querySelector(".grain").style.backgroundImage = "url(" + c.toDataURL("image/png") + ")";
  });

  boot(function reveal() {
    var nodes = document.querySelectorAll("[data-reveal]");
    if (reduce || !("IntersectionObserver" in window)) {
      nodes.forEach(function (n) { n.classList.add("in"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("in");
        io.unobserve(entry.target);
        if (entry.target.querySelector("[data-count]")) countHours(entry.target);
      });
    }, { threshold: 0.22, rootMargin: "0px 0px -8% 0px" });
    nodes.forEach(function (n) { io.observe(n); });
  });

  function countHours(root) {
    var nodes = root.querySelectorAll("[data-count]");
    var start = performance.now();
    var dur = 1000;
    function frame(now) {
      var t = Math.min(1, (now - start) / dur);
      var e = 1 - Math.pow(1 - t, 3);
      nodes.forEach(function (n) {
        n.textContent = (Number(n.dataset.count) * e).toFixed(1);
      });
      var total = document.getElementById("hours-total");
      if (total && root.contains(total)) total.textContent = (9.5 * e).toFixed(1);
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  boot(function rail() {
    var links = document.querySelectorAll(".rail a");
    function setCurrent(id) {
      links.forEach(function (a) {
        var on = a.getAttribute("href") === "#" + id;
        if (on) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
    }
    if (!("IntersectionObserver" in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) setCurrent(entry.target.id);
      });
    }, { rootMargin: "-45% 0px -48% 0px", threshold: 0 });
    document.querySelectorAll("main section").forEach(function (s) { io.observe(s); });
  });

  boot(function scroll() {
    var queued = false;
    function paint() {
      queued = false;
      var y = window.scrollY || 0;
      var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      progress.style.transform = "scaleX(" + Math.min(1, y / max) + ")";
      nav.classList.toggle("is-solid", y > 20);
      if (!reduce) {
        var shift = Math.min(y, hero.offsetHeight) * 0.16;
        photo.style.setProperty("--parallax", shift.toFixed(2) + "px");
      }
    }
    window.addEventListener("scroll", function () {
      if (!queued) {
        queued = true;
        requestAnimationFrame(paint);
      }
    }, { passive: true });
    paint();
  });

  var audio = (function () {
    var ctx = null;
    var pad = null;
    var on = false;
    var failed = false;

    function build() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("no audio");
      ctx = new AC();
      var master = ctx.createGain();
      master.gain.value = 0.8;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 18;
      comp.ratio.value = 2.2;
      comp.attack.value = 0.02;
      comp.release.value = 0.28;
      master.connect(comp);
      comp.connect(ctx.destination);

      var rate = ctx.sampleRate;
      var length = Math.floor(rate * 1.8);
      var impulse = ctx.createBuffer(2, length, rate);
      for (var c = 0; c < 2; c++) {
        var data = impulse.getChannelData(c);
        for (var i = 0; i < length; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.4);
        }
      }
      var verb = ctx.createConvolver();
      verb.buffer = impulse;
      var wet = ctx.createGain();
      wet.gain.value = 0.28;
      verb.connect(wet);
      wet.connect(master);

      pad = ctx.createGain();
      pad.gain.value = 0.0001;
      pad.connect(master);
      pad.connect(verb);

      var voices = [
        { f: 55, type: "sine", g: 0.18, lfo: 0.05 },
        { f: 82.41, type: "sine", g: 0.09, lfo: 0.07 },
        { f: 110, type: "triangle", g: 0.05, lfo: 0.04 },
        { f: 164.81, type: "sine", g: 0.022, lfo: 0.06 }
      ];
      voices.forEach(function (v) {
        var osc = ctx.createOscillator();
        osc.type = v.type;
        osc.frequency.value = v.f;
        var gain = ctx.createGain();
        gain.gain.value = v.g;
        var lfo = ctx.createOscillator();
        lfo.frequency.value = v.lfo;
        var lfoGain = ctx.createGain();
        lfoGain.gain.value = 2.2;
        lfo.connect(lfoGain);
        lfoGain.connect(osc.detune);
        lfo.start();
        osc.connect(gain);
        gain.connect(pad);
        osc.start();
      });

      var noiseLen = rate * 2;
      var noiseBuf = ctx.createBuffer(1, noiseLen, rate);
      var nd = noiseBuf.getChannelData(0);
      for (var n = 0; n < noiseLen; n++) nd[n] = Math.random() * 2 - 1;
      var noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      noise.loop = true;
      var filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 320;
      var ng = ctx.createGain();
      ng.gain.value = 0.03;
      noise.connect(filter);
      filter.connect(ng);
      ng.connect(pad);
      noise.start();
    }

    function fade(up) {
      var now = ctx.currentTime;
      pad.gain.cancelScheduledValues(now);
      pad.gain.setValueAtTime(Math.max(0.0001, pad.gain.value), now);
      pad.gain.linearRampToValueAtTime(up ? 0.72 : 0.0001, now + (up ? 1.15 : 0.55));
    }

    function tick(freq) {
      if (!ctx || !on) return;
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.62), now + 0.09);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    return {
      get on() { return on; },
      tick: tick,
      async toggle() {
        if (failed) return false;
        try {
          if (!ctx) build();
          if (ctx.state === "suspended") await ctx.resume();
        } catch (err) {
          failed = true;
          return false;
        }
        if (on) {
          tick(430);
          on = false;
          fade(false);
        } else {
          on = true;
          fade(true);
          tick(640);
        }
        return on;
      }
    };
  })();

  boot(function soundButton() {
    var btn = document.getElementById("sound");
    var label = document.getElementById("sound-label");
    btn.addEventListener("click", async function () {
      var active = await audio.toggle();
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      label.textContent = active ? "Sound On" : "Sound Off";
      btn.setAttribute("aria-label", active
        ? "Sound on. Turn off the room tone."
        : "Sound off. Turn on the room tone.");
    });
  });

  boot(function atmosphere() {
    var glCanvas = document.getElementById("atmosphere");
    var moteCanvas = document.getElementById("motes");
    var gl = null;
    var program = null;
    var buf = null;
    var locs = null;
    var moteCtx = moteCanvas.getContext("2d");
    var motes = [];
    var bokeh = [];
    var running = false;
    var raf = 0;
    var cssW = 1;
    var cssH = 1;
    var dpr = 1;
    var webglOn = false;

    function compile(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    function initGL() {
      gl = glCanvas.getContext("webgl", {
        alpha: true,
        premultipliedAlpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power"
      });
      if (!gl) return false;
      var vs = compile(gl.VERTEX_SHADER, [
        "attribute vec2 aPos;",
        "void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }"
      ].join("\n"));
      var fs = compile(gl.FRAGMENT_SHADER, [
        "precision mediump float;",
        "uniform vec2 uRes;",
        "uniform float uTime;",
        "uniform float uLive;",
        "void main(){",
        "  vec2 uv = gl_FragCoord.xy / uRes;",
        "  float horizon = 0.52;",
        "  float wave = sin(uv.x * 14.0 + uTime * 0.55) * 0.005 + sin(uv.x * 34.0 - uTime) * 0.002;",
        "  float y = uv.y - horizon - wave;",
        "  float band = exp(-y * y * 46.0);",
        "  float line = smoothstep(0.028, 0.0, abs(y)) * 0.45;",
        "  float shafts = 0.0;",
        "  for (int i = 0; i < 6; i++) {",
        "    float fi = float(i);",
        "    float x = 0.2 + fi * 0.11 + sin(uTime * 0.17 + fi) * 0.006;",
        "    float dx = uv.x - x;",
        "    float above = smoothstep(horizon - 0.12, horizon + 0.08, uv.y);",
        "    float fade = 1.0 - smoothstep(horizon + 0.02, horizon + 0.46, uv.y);",
        "    float w = 0.02 + fi * 0.005;",
        "    shafts += exp(-(dx * dx) / (w * w)) * above * fade * (0.45 + 0.55 * sin(uTime * 0.35 + fi));",
        "  }",
        "  vec3 gold = vec3(0.839, 0.698, 0.431);",
        "  vec3 hot = vec3(0.86, 0.42, 0.32);",
        "  vec3 col = gold * (band * 0.5 + line) + hot * shafts * 0.42;",
        "  float alpha = band * 0.22 + line * 0.28 + shafts * 0.2;",
        "  float quietTop = smoothstep(0.66, 0.96, uv.y);",
        "  float quietBot = smoothstep(0.36, 0.05, uv.y);",
        "  alpha *= (1.0 - quietTop * 0.88) * (1.0 - quietBot * 0.8) * uLive;",
        "  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));",
        "}"
      ].join("\n"));
      if (!vs || !fs) return false;
      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      locs = {
        pos: gl.getAttribLocation(program, "aPos"),
        res: gl.getUniformLocation(program, "uRes"),
        time: gl.getUniformLocation(program, "uTime"),
        live: gl.getUniformLocation(program, "uLive")
      };
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      return locs.pos >= 0;
    }

    function seed() {
      motes = [];
      bokeh = [];
      var count = cssW < 700 ? 32 : 64;
      for (var i = 0; i < count; i++) {
        motes.push({
          x: Math.random() * cssW,
          y: Math.random() * cssH,
          r: Math.random() * 1.6 + 0.4,
          s: Math.random() * 0.22 + 0.05,
          a: Math.random() * 0.35 + 0.08,
          drift: Math.random() * 0.35 + 0.05,
          phase: Math.random() * Math.PI * 2,
          warm: Math.random() > 0.18
        });
      }
      var orbs = cssW < 700 ? 3 : 5;
      for (var b = 0; b < orbs; b++) {
        bokeh.push({
          x: Math.random() * cssW,
          y: cssH * (0.35 + Math.random() * 0.5),
          r: 14 + Math.random() * 22,
          s: 0.03 + Math.random() * 0.04,
          a: 0.012 + Math.random() * 0.012,
          phase: Math.random() * 6
        });
      }
    }

    function resize() {
      var rect = hero.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, cssW < 700 ? 1.2 : 1.5);
      var w = Math.round(cssW * dpr);
      var h = Math.round(cssH * dpr);
      if (glCanvas.width !== w || glCanvas.height !== h) {
        glCanvas.width = w;
        glCanvas.height = h;
        moteCanvas.width = w;
        moteCanvas.height = h;
      }
      if (!motes.length) seed();
    }

    function drawMotes(time) {
      moteCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      moteCtx.clearRect(0, 0, cssW, cssH);
      if (!webglOn) {
        var hy = cssH * 0.48;
        var grad = moteCtx.createLinearGradient(0, hy - 30, 0, hy + 30);
        grad.addColorStop(0, "rgba(214,178,110,0)");
        grad.addColorStop(0.5, "rgba(214,178,110,0.28)");
        grad.addColorStop(1, "rgba(214,178,110,0)");
        moteCtx.fillStyle = grad;
        moteCtx.fillRect(0, hy - 30, cssW, 60);
      }
      bokeh.forEach(function (p) {
        if (!reduce) {
          p.y -= p.s;
          p.x += Math.sin(time * 0.0002 + p.phase) * 0.12;
          if (p.y < -p.r) p.y = cssH + p.r;
        }
        moteCtx.beginPath();
        moteCtx.fillStyle = "rgba(214,178,110," + p.a + ")";
        moteCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        moteCtx.fill();
      });
      motes.forEach(function (p) {
        if (!reduce) {
          p.y -= p.s;
          p.x += Math.sin(time * 0.00035 + p.phase) * p.drift;
          if (p.y < -4) {
            p.y = cssH + 4;
            p.x = Math.random() * cssW;
          }
          if (p.x < -8) p.x = cssW + 8;
          if (p.x > cssW + 8) p.x = -8;
        }
        moteCtx.beginPath();
        moteCtx.fillStyle = p.warm
          ? "rgba(240,215,162," + p.a + ")"
          : "rgba(200,30,58," + (p.a * 0.85) + ")";
        moteCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        moteCtx.fill();
      });
    }

    function drawGL(time) {
      if (!webglOn) return;
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(locs.pos);
      gl.vertexAttribPointer(locs.pos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(locs.res, glCanvas.width, glCanvas.height);
      gl.uniform1f(locs.time, reduce ? 2.4 : time * 0.001);
      gl.uniform1f(locs.live, reduce ? 0.65 : 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function frame(time) {
      raf = 0;
      if (!running) return;
      drawGL(time);
      drawMotes(time);
      if (!reduce) raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running) return;
      running = true;
      if (!raf) raf = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    webglOn = initGL();
    resize();
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting && !document.hidden) start();
        else stop();
      }, { threshold: 0.02 });
      io.observe(hero);
    } else {
      start();
    }
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop();
      else if (hero.getBoundingClientRect().bottom > 0) start();
    });
    var resizeTimer = 0;
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        motes = [];
        bokeh = [];
        resize();
        if (reduce) {
          drawGL(0);
          drawMotes(0);
        }
      }, 120);
    });
    if (reduce) {
      drawGL(0);
      drawMotes(0);
    } else {
      start();
    }
  });

  boot(function timeline() {
    var segs = Array.prototype.slice.call(document.querySelectorAll(".seg"));
    var ruler = document.getElementById("ruler");
    var ghost = document.getElementById("d-ghost");
    var kicker = document.getElementById("d-kicker");
    var range = document.getElementById("d-range");
    var title = document.getElementById("d-title");
    var dur = document.getElementById("d-dur");
    var focus = document.getElementById("d-focus");
    var output = document.getElementById("d-output");
    var count = document.getElementById("block-count");
    var index = 0;
    var timer = 0;

    function paint(seg) {
      ghost.textContent = seg.dataset.ghost;
      kicker.textContent = seg.dataset.kicker;
      range.textContent = seg.dataset.range;
      title.textContent = seg.dataset.title;
      dur.textContent = seg.dataset.duration;
      focus.textContent = seg.dataset.focus;
      output.textContent = seg.dataset.output;
      count.textContent = String(index + 1).padStart(2, "0") + " / 09";
    }

    function center(seg) {
      var left = seg.offsetLeft - (ruler.clientWidth - seg.offsetWidth) / 2;
      ruler.scrollTo({ left: Math.max(0, left), behavior: reduce ? "auto" : "smooth" });
    }

    function select(i, user) {
      index = (i + segs.length) % segs.length;
      var seg = segs[index];
      segs.forEach(function (s) {
        s.setAttribute("aria-pressed", s === seg ? "true" : "false");
      });
      day.dataset.tone = seg.dataset.tone;
      window.clearTimeout(timer);
      if (user && !reduce) {
        detail.classList.add("is-swap");
        timer = window.setTimeout(function () {
          paint(seg);
          detail.classList.remove("is-swap");
        }, 140);
      } else {
        detail.classList.remove("is-swap");
        paint(seg);
      }
      if (user) {
        center(seg);
        if (document.activeElement && document.activeElement.classList.contains("seg")) seg.focus();
        var tone = seg.dataset.tone;
        audio.tick(tone === "break" ? 620 : tone === "work" ? 470 : 540);
      }
    }

    segs.forEach(function (seg, i) {
      seg.addEventListener("click", function () { select(i, true); });
    });
    ruler.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        select(index + 1, true);
        segs[index].focus();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        select(index - 1, true);
        segs[index].focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        select(0, true);
        segs[0].focus();
      } else if (e.key === "End") {
        e.preventDefault();
        select(segs.length - 1, true);
        segs[segs.length - 1].focus();
      }
    });
    document.getElementById("prev-block").addEventListener("click", function () { select(index - 1, true); });
    document.getElementById("next-block").addEventListener("click", function () { select(index + 1, true); });
    select(0, false);
  });

  boot(function rsvp() {
    var form = document.getElementById("rsvp-form");
    var nameInput = document.getElementById("guest-name");
    var dateCount = document.getElementById("date-count");
    var error1 = document.getElementById("error-1");
    var error2 = document.getElementById("error-2");
    var focusInput = document.getElementById("focus-custom");
    var formatInput = document.getElementById("format-custom");
    var focusChips = document.getElementById("focus-chips");
    var formatChips = document.getElementById("format-chips");
    var current = 1;
    var passData = null;

    function clean(value, max) {
      return String(value || "").replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
    }

    function dates() {
      return Array.prototype.map.call(
        document.querySelectorAll('.date[aria-pressed="true"]'),
        function (b) { return b.dataset.label; }
      );
    }

    function hint() {
      var n = dates().length;
      if (!n) dateCount.textContent = "Select at least one day. Target is Fri Dec 25.";
      else if (n === 1) dateCount.textContent = "1 day selected.";
      else dateCount.textContent = n + " days selected.";
    }

    function chosen(group, input) {
      var typed = clean(input.value, 80);
      if (typed) return typed;
      var on = group.querySelector('[aria-pressed="true"]');
      return on ? on.dataset.value : "";
    }

    function bindSingle(group, input) {
      group.querySelectorAll(".chip").forEach(function (chip) {
        chip.addEventListener("click", function () {
          var was = chip.getAttribute("aria-pressed") === "true";
          group.querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
          if (!was) {
            chip.setAttribute("aria-pressed", "true");
            input.value = "";
          }
          audio.tick(680);
        });
      });
      input.addEventListener("input", function () {
        if (clean(input.value, 80)) {
          group.querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
        }
      });
    }

    document.querySelectorAll(".date").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var on = btn.getAttribute("aria-pressed") === "true";
        btn.setAttribute("aria-pressed", on ? "false" : "true");
        hint();
        error1.textContent = "";
        audio.tick(640);
      });
    });
    bindSingle(focusChips, focusInput);
    bindSingle(formatChips, formatInput);
    nameInput.addEventListener("input", function () { error1.textContent = ""; });

    function show(n, user) {
      current = n;
      document.querySelectorAll(".step").forEach(function (step) {
        var on = Number(step.dataset.step) === n;
        step.hidden = !on;
        step.classList.toggle("is-on", on);
      });
      document.querySelectorAll("[data-step-ind]").forEach(function (btn) {
        var i = Number(btn.dataset.stepInd);
        btn.classList.toggle("is-now", i === n);
        btn.classList.toggle("is-done", i < n);
        if (i === n) btn.setAttribute("aria-current", "step");
        else btn.removeAttribute("aria-current");
      });
      if (n === 3) mint();
      if (user) {
        audio.tick(720);
        var target = document.getElementById("step-" + n);
        target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }
    }

    function monogram(name) {
      var parts = name.split(" ").filter(Boolean);
      var raw = parts.length >= 2 ? parts[0].charAt(0) + parts[parts.length - 1].charAt(0) : name.slice(0, 2);
      return raw.toUpperCase();
    }

    function bodyText(data) {
      return [
        "2027 Mastermind & Content Sprint",
        "Austin, Texas. 9:00 AM to 6:30 PM CT.",
        "Name: " + data.name,
        "Dates that work: " + data.dates.join(", "),
        "2027 focus: " + data.focus,
        "Format to film: " + data.format,
        "Target day: Friday, Dec 25, 2026. Flexible Dec 25 to Dec 30."
      ].join("\n");
    }

    function smsHref(text) {
      var q = encodeURIComponent(text);
      return /Android/i.test(navigator.userAgent) ? "sms:?body=" + q : "sms:&body=" + q;
    }

    function mint() {
      if (!passData) return;
      var text = bodyText(passData);
      document.getElementById("pass-mark").textContent = monogram(passData.name);
      document.getElementById("pass-name").textContent = passData.name;
      document.getElementById("pass-dates").textContent = passData.dates.join(", ");
      document.getElementById("pass-focus").textContent = passData.focus;
      document.getElementById("pass-format").textContent = passData.format;
      document.getElementById("pass-note").textContent = passData.dates.indexOf("Fri Dec 25") !== -1
        ? "Includes the target day, Fri Dec 25."
        : "Target day is Fri Dec 25. These are the days that work.";
      document.getElementById("rsvp-plain").textContent = text;
      document.getElementById("sms-link").setAttribute("href", smsHref(text));
      var pass = document.getElementById("pass");
      pass.classList.remove("mint");
      void pass.offsetWidth;
      pass.classList.add("mint");
    }

    function step1() {
      var name = clean(nameInput.value, 48);
      var picked = dates();
      if (!name || !/\p{L}/u.test(name)) {
        error1.textContent = "Add your name to continue.";
        nameInput.focus();
        return;
      }
      if (!picked.length) {
        error1.textContent = "Select at least one day.";
        return;
      }
      error1.textContent = "";
      passData = passData || {};
      passData.name = name;
      passData.dates = picked;
      show(2, true);
    }

    function step2() {
      var focus = chosen(focusChips, focusInput);
      var format = chosen(formatChips, formatInput);
      if (!focus) {
        error2.textContent = "Add a 2027 focus. Tap one, or type your own.";
        return;
      }
      if (!format) {
        error2.textContent = "Add a format to film. Tap one, or type your own.";
        return;
      }
      error2.textContent = "";
      passData.focus = focus;
      passData.format = format;
      show(3, true);
    }

    document.getElementById("to-step-2").addEventListener("click", step1);
    document.getElementById("to-step-3").addEventListener("click", step2);
    document.getElementById("back-1").addEventListener("click", function () { show(1, true); });
    document.getElementById("edit-rsvp").addEventListener("click", function () { show(1, true); });
    document.querySelectorAll("[data-step-ind]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var i = Number(btn.dataset.stepInd);
        if (i < current) show(i, true);
      });
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (current === 1) step1();
      else if (current === 2) step2();
    });

    var copyBtn = document.getElementById("copy-rsvp");
    var copyStatus = document.getElementById("copy-status");
    copyBtn.addEventListener("click", async function () {
      audio.tick(860);
      var text = document.getElementById("rsvp-plain").textContent;
      var ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (err) { ok = false; }
      if (!ok) {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand("copy"); } catch (err2) { ok = false; }
        ta.remove();
      }
      copyStatus.textContent = ok ? "RSVP text copied." : "Select the RSVP text above and copy it.";
      copyStatus.classList.toggle("is-ok", ok);
      if (ok) {
        copyBtn.textContent = "Copied";
        copyBtn.classList.add("is-copied");
        window.setTimeout(function () {
          copyBtn.textContent = "Copy RSVP Text";
          copyBtn.classList.remove("is-copied");
        }, 1800);
      }
    });
    document.getElementById("sms-link").addEventListener("click", function () { audio.tick(760); });
    hint();
    show(1, false);
  });

  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener("click", function () { audio.tick(520); });
  });
})();
