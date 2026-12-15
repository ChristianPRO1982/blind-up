(function () {
  const DEFAULT_ZOOM = 40;
  const ZOOM_STEP = 1.25;
  const MIN_ZOOM = 10;
  const MAX_ZOOM = 1200;
  const MIN_REGION_SPAN = 0.1;
  const ROUND_TRANSITION_TITLES = {
    2: "Round 2 — Reverse",
    3: "Round 3 — Escalation",
  };
  const PLAYER_DRAFT_STORAGE_KEY = "blindup-player-draft";
  const PLAYER_RETURN_URL_STORAGE_KEY = "blindup-player-return-url";
  const RESTORE_EDITOR_DRAFT_STORAGE_KEY = "blindup-restore-editor-draft";
  let fallbackWaveformAudioContext = null;

  function hasFactoryMethod(candidate) {
    return candidate !== null && candidate !== undefined && typeof candidate.create === "function";
  }

  function pickFactory(...candidates) {
    for (const candidate of candidates) {
      if (hasFactoryMethod(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  function getFallbackWaveformAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      return null;
    }
    if (fallbackWaveformAudioContext === null) {
      fallbackWaveformAudioContext = new AudioContextClass();
    }
    return fallbackWaveformAudioContext;
  }

  function clamp(value, minimum, maximum) {
    return Math.min(Math.max(value, minimum), maximum);
  }

  function formatTime(value) {
    if (!Number.isFinite(value)) {
      return "--:--.-";
    }

    const minutes = Math.floor(value / 60);
    const seconds = value - minutes * 60;
    return `${String(minutes).padStart(2, "0")}:${seconds
      .toFixed(1)
      .padStart(4, "0")}`;
  }

  function formatDuration(value) {
    if (!Number.isFinite(value)) {
      return "--.-s";
    }

    return `${value.toFixed(1)}s`;
  }

  function formatCardDuration(start, duration) {
    return `Start: ${formatTime(start)}  Duration: ${formatDuration(duration)}`;
  }

  function formatCountdown(value) {
    return `${Math.max(0, value).toFixed(1)}s`;
  }

  function normalizeText(value) {
    return `${value || ""}`.trim();
  }

  function basenameFromPath(value) {
    const normalized = normalizeText(value);
    if (normalized === "") {
      return "";
    }
    const segments = normalized.split("/");
    return segments[segments.length - 1] || normalized;
  }

  function isRenderableHintText(value) {
    const normalized = normalizeText(value);
    return normalized !== "" && normalized !== "-";
  }

  function appendMultilineText(container, value) {
    const lines = `${value || ""}`.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (index > 0) {
        container.appendChild(document.createElement("br"));
      }
      container.appendChild(document.createTextNode(line));
    });
  }

  function blindtestUpdatedAtValue(blindtest) {
    const parsed = Date.parse(normalizeText(blindtest && blindtest.updated_at));
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function readSessionJson(key) {
    try {
      const rawValue = window.sessionStorage.getItem(key);
      return rawValue ? JSON.parse(rawValue) : null;
    } catch (error) {
      return null;
    }
  }

  function numberOrNull(value) {
    if (value === "" || value === null || value === undefined) {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function createEmitter() {
    const listeners = new Map();
    return {
      on(eventName, handler) {
        if (!listeners.has(eventName)) {
          listeners.set(eventName, []);
        }
        listeners.get(eventName).push(handler);
      },
      emit(eventName, ...args) {
        for (const handler of listeners.get(eventName) || []) {
          handler(...args);
        }
      },
    };
  }

  function shuffleList(items) {
    const shuffled = items.slice();
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
  }

  function createWaveSurferFallback() {
    class FallbackWaveSurfer {
      constructor(options) {
        this.options = options;
        this.container =
          typeof options.container === "string"
            ? document.querySelector(options.container)
            : options.container;
        this.emitter = createEmitter();
        this.plugins = [];
        this.pxPerSec = DEFAULT_ZOOM;
        this.audio = new Audio();
        this.audio.preload = "metadata";
        this.destroyed = false;
        this.duration = 0;
        this.waveformLoadToken = 0;
        this.peaks = null;
        this.resizeObserver = null;
        this.handleTrackClick = this.handleTrackClick.bind(this);
        this.handleTimeUpdate = this.handleTimeUpdate.bind(this);
        this.handleLoadedMetadata = this.handleLoadedMetadata.bind(this);
        this.handleAudioError = this.handleAudioError.bind(this);
        this.setupDom();
        this.bindAudioEvents();
        for (const plugin of options.plugins || []) {
          this.registerPlugin(plugin);
        }
        if (options.url) {
          this.load(options.url);
        }
      }

      setupDom() {
        this.container.innerHTML = "";
        this.scroll = document.createElement("div");
        this.scroll.className = "waveform-scroll";
        this.track = document.createElement("div");
        this.track.className = "waveform-track";
        this.waveCanvas = document.createElement("canvas");
        this.waveCanvas.className = "waveform-canvas";
        this.progress = document.createElement("div");
        this.progress.className = "waveform-progress";
        this.progressCanvas = document.createElement("canvas");
        this.progressCanvas.className = "waveform-canvas waveform-canvas-progress";
        this.track.appendChild(this.waveCanvas);
        this.track.appendChild(this.progress);
        this.progress.appendChild(this.progressCanvas);
        this.scroll.appendChild(this.track);
        this.container.appendChild(this.scroll);
        this.track.addEventListener("click", this.handleTrackClick);

        if ("ResizeObserver" in window) {
          this.resizeObserver = new ResizeObserver(() => this.render());
          this.resizeObserver.observe(this.container);
        }
      }

      bindAudioEvents() {
        this.audio.addEventListener("timeupdate", this.handleTimeUpdate);
        this.audio.addEventListener("loadedmetadata", this.handleLoadedMetadata);
        this.audio.addEventListener("durationchange", this.handleLoadedMetadata);
        this.audio.addEventListener("error", this.handleAudioError);
      }

      handleTrackClick(event) {
        const rect = this.track.getBoundingClientRect();
        if (rect.width === 0) {
          return;
        }

        const progress = clamp((event.clientX - rect.left) / rect.width, 0, 1);
        this.seekTo(progress);
        this.emitter.emit("interaction");
      }

      handleTimeUpdate() {
        this.updateProgress();
        this.emitter.emit("timeupdate", this.getCurrentTime());
      }

      handleLoadedMetadata() {
        this.duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
        this.render();
        this.emitter.emit("ready");
      }

      handleAudioError() {
        this.emitter.emit("error", new Error("Audio unavailable"));
      }

      render() {
        const width = Math.max(
          this.container.clientWidth || 0,
          (this.duration || 1) * this.pxPerSec
        );
        this.track.style.width = `${width}px`;
        this.track.style.height = `${this.options.height || 120}px`;
        this.drawWaveform();
        this.updateProgress();
        for (const plugin of this.plugins) {
          if (typeof plugin.refresh === "function") {
            plugin.refresh();
          }
        }
      }

      updateProgress() {
        if (!this.duration) {
          this.progress.style.width = "0";
          return;
        }

        const ratio = clamp(this.audio.currentTime / this.duration, 0, 1);
        this.progress.style.width = `${ratio * 100}%`;
      }

      load(url) {
        this.audio.pause();
        this.audio.src = url;
        this.audio.load();
        this.loadWaveformPeaks(url).catch(() => {
          this.peaks = null;
          this.render();
        });
      }

      registerPlugin(plugin) {
        plugin.init(this);
        this.plugins.push(plugin);
        return plugin;
      }

      on(eventName, handler) {
        this.emitter.on(eventName, handler);
      }

      playPause() {
        if (this.audio.paused) {
          this.audio.play().catch(() => {});
          return;
        }

        this.audio.pause();
      }

      seekTo(progress) {
        if (!this.duration) {
          return;
        }

        this.audio.currentTime = this.duration * clamp(progress, 0, 1);
        this.updateProgress();
        this.emitter.emit("timeupdate", this.getCurrentTime());
      }

      zoom(pixelsPerSecond) {
        this.pxPerSec = Math.max(MIN_ZOOM, pixelsPerSecond);
        this.render();
      }

      getCurrentTime() {
        return this.audio.currentTime || 0;
      }

      getDuration() {
        return this.duration || 0;
      }

      getTrackElement() {
        return this.track;
      }

      destroy() {
        if (this.destroyed) {
          return;
        }

        this.destroyed = true;
        this.waveformLoadToken += 1;
        this.audio.pause();
        this.audio.removeEventListener("timeupdate", this.handleTimeUpdate);
        this.audio.removeEventListener("loadedmetadata", this.handleLoadedMetadata);
        this.audio.removeEventListener("durationchange", this.handleLoadedMetadata);
        this.audio.removeEventListener("error", this.handleAudioError);
        this.track.removeEventListener("click", this.handleTrackClick);
        for (const plugin of this.plugins) {
          if (typeof plugin.destroy === "function") {
            plugin.destroy();
          }
        }
        if (this.resizeObserver !== null) {
          this.resizeObserver.disconnect();
        }
        this.audio.removeAttribute("src");
        this.audio.load();
        this.container.innerHTML = "";
      }

      async loadWaveformPeaks(url) {
        const audioContext = getFallbackWaveformAudioContext();
        if (audioContext === null) {
          this.peaks = null;
          this.render();
          return;
        }

        const loadToken = this.waveformLoadToken + 1;
        this.waveformLoadToken = loadToken;
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error("Audio unavailable");
        }

        const arrayBuffer = await response.arrayBuffer();
        const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
        if (this.destroyed || this.waveformLoadToken !== loadToken) {
          return;
        }

        this.peaks = this.buildPeaks(decoded);
        this.render();
      }

      buildPeaks(audioBuffer) {
        const channelCount = audioBuffer.numberOfChannels;
        const sampleCount = Math.max(320, Math.min(2000, Math.floor(audioBuffer.duration * 18)));
        const samplesPerPeak = Math.max(1, Math.floor(audioBuffer.length / sampleCount));
        const peaks = new Array(sampleCount).fill(0);

        for (let peakIndex = 0; peakIndex < sampleCount; peakIndex += 1) {
          const start = peakIndex * samplesPerPeak;
          const end = Math.min(audioBuffer.length, start + samplesPerPeak);
          let maxAmplitude = 0;
          for (let channelIndex = 0; channelIndex < channelCount; channelIndex += 1) {
            const channelData = audioBuffer.getChannelData(channelIndex);
            for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
              const amplitude = Math.abs(channelData[sampleIndex] || 0);
              if (amplitude > maxAmplitude) {
                maxAmplitude = amplitude;
              }
            }
          }
          peaks[peakIndex] = maxAmplitude;
        }

        return peaks;
      }

      drawWaveform() {
        this.drawWaveformLayer(this.waveCanvas, "base");
        this.drawWaveformLayer(this.progressCanvas, "progress");
      }

      drawWaveformLayer(canvas, mode) {
        const width = Math.max(1, Math.floor(this.track.clientWidth || 1));
        const height = Math.max(1, Math.floor(this.track.clientHeight || this.options.height || 120));
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(width * ratio));
        canvas.height = Math.max(1, Math.floor(height * ratio));
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const context = canvas.getContext("2d");
        if (!context) {
          return;
        }

        context.setTransform(1, 0, 0, 1, 0, 0);
        context.scale(ratio, ratio);
        context.clearRect(0, 0, width, height);

        const centerY = height / 2;
        const verticalPadding = 10;
        const availableHeight = Math.max(12, height - verticalPadding * 2);

        context.strokeStyle =
          mode === "progress" ? "rgba(255, 230, 107, 0.95)" : "rgba(130, 220, 255, 0.9)";
        context.lineWidth = 2;
        context.lineCap = "round";

        if (!Array.isArray(this.peaks) || this.peaks.length === 0) {
          context.beginPath();
          context.moveTo(0, centerY);
          context.lineTo(width, centerY);
          context.stroke();
          return;
        }

        const step = width / this.peaks.length;
        for (let index = 0; index < this.peaks.length; index += 1) {
          const amplitude = Math.max(0.03, this.peaks[index]);
          const barHeight = (availableHeight * amplitude) / 2;
          const x = index * step + step / 2;
          context.beginPath();
          context.moveTo(x, centerY - barHeight);
          context.lineTo(x, centerY + barHeight);
          context.stroke();
        }
      }
    }

    return {
      create(options) {
        return new FallbackWaveSurfer(options);
      },
    };
  }

  function createRegionsFallback() {
    class FallbackRegion {
      constructor(plugin, options) {
        this.plugin = plugin;
        this.start = 0;
        this.end = 0;
        this.drag = options.drag !== false;
        this.resize = options.resize !== false;
        this.pending = Boolean(options.pending);
        this.pointerState = null;
        this.handlePointerMove = this.handlePointerMove.bind(this);
        this.handlePointerUp = this.handlePointerUp.bind(this);
        this.element = document.createElement("div");
        this.element.className = "waveform-region";
        this.leftHandle = document.createElement("div");
        this.leftHandle.className = "region-handle start";
        this.rightHandle = document.createElement("div");
        this.rightHandle.className = "region-handle end";
        this.element.appendChild(this.leftHandle);
        this.element.appendChild(this.rightHandle);
        this.attachEvents();
        this.setOptions(options, false);
      }

      attachEvents() {
        this.element.addEventListener("pointerdown", (event) => {
          event.stopPropagation();
          if (!this.plugin.wavesurfer.getDuration()) {
            return;
          }

          let mode = "move";
          if (event.target === this.leftHandle && this.resize) {
            mode = "resize-start";
          } else if (event.target === this.rightHandle && this.resize) {
            mode = "resize-end";
          } else if (!this.drag) {
            return;
          }

          this.pointerState = {
            mode,
            pointerId: event.pointerId,
            originX: event.clientX,
            initialStart: this.start,
            initialEnd: this.end,
          };
          this.element.classList.add("is-dragging");
          document.addEventListener("pointermove", this.handlePointerMove);
          document.addEventListener("pointerup", this.handlePointerUp);
        });
      }

      handlePointerMove(event) {
        if (this.pointerState === null || event.pointerId !== this.pointerState.pointerId) {
          return;
        }

        const track = this.plugin.wavesurfer.getTrackElement();
        const rect = track.getBoundingClientRect();
        const duration = this.plugin.wavesurfer.getDuration() || 1;
        if (rect.width === 0) {
          return;
        }

        const deltaSec = ((event.clientX - this.pointerState.originX) / rect.width) * duration;
        if (this.pointerState.mode === "move") {
          this.setOptions(
            {
              start: this.pointerState.initialStart + deltaSec,
              end: this.pointerState.initialEnd + deltaSec,
            },
            true
          );
          return;
        }

        if (this.pointerState.mode === "resize-start") {
          this.setOptions(
            {
              start: this.pointerState.initialStart + deltaSec,
              end: this.pointerState.initialEnd,
            },
            true
          );
          return;
        }

        this.setOptions(
          {
            start: this.pointerState.initialStart,
            end: this.pointerState.initialEnd + deltaSec,
          },
          true
        );
      }

      handlePointerUp() {
        this.element.classList.remove("is-dragging");
        document.removeEventListener("pointermove", this.handlePointerMove);
        document.removeEventListener("pointerup", this.handlePointerUp);
        this.pointerState = null;
        this.plugin.emitter.emit("region-update-end", this);
      }

      constrain(start, end) {
        const duration = this.plugin.wavesurfer.getDuration();
        let nextStart = Math.max(0, start);
        let nextEnd = end;

        if (Number.isFinite(duration) && duration > 0) {
          nextStart = Math.min(nextStart, duration - MIN_REGION_SPAN);
          nextEnd = Math.min(nextEnd, duration);
        }

        if (nextEnd <= nextStart) {
          nextEnd = nextStart + MIN_REGION_SPAN;
        }

        if (Number.isFinite(duration) && duration > 0 && nextEnd > duration) {
          nextEnd = duration;
          nextStart = Math.max(0, nextEnd - MIN_REGION_SPAN);
        }

        return { start: nextStart, end: nextEnd };
      }

      setOptions(options, emitUpdate) {
        const constrained = this.constrain(
          Number.isFinite(options.start) ? options.start : this.start,
          Number.isFinite(options.end) ? options.end : this.end
        );
        this.start = constrained.start;
        this.end = constrained.end;
        if (Object.hasOwn(options, "pending")) {
          this.pending = Boolean(options.pending);
        }
        if (Object.hasOwn(options, "drag")) {
          this.drag = Boolean(options.drag);
        }
        if (Object.hasOwn(options, "resize")) {
          this.resize = Boolean(options.resize);
        }
        this.render();
        if (emitUpdate) {
          this.plugin.emitter.emit("region-updated", this);
        }
      }

      render() {
        const track = this.plugin.wavesurfer.getTrackElement();
        const duration = this.plugin.wavesurfer.getDuration() || 1;
        const trackWidth = track.getBoundingClientRect().width || track.clientWidth || 1;
        const left = (this.start / duration) * trackWidth;
        const width = Math.max(((this.end - this.start) / duration) * trackWidth, 2);
        this.element.style.left = `${left}px`;
        this.element.style.width = `${width}px`;
        this.element.classList.toggle("pending", this.pending);
        this.leftHandle.hidden = !this.resize;
        this.rightHandle.hidden = !this.resize;
      }

      mount() {
        this.plugin.wavesurfer.getTrackElement().appendChild(this.element);
        this.render();
      }

      remove() {
        this.element.remove();
      }
    }

    class FallbackRegionsPlugin {
      constructor() {
        this.emitter = createEmitter();
        this.region = null;
        this.wavesurfer = null;
      }

      init(wavesurfer) {
        this.wavesurfer = wavesurfer;
      }

      on(eventName, handler) {
        this.emitter.on(eventName, handler);
      }

      addRegion(options) {
        this.clearRegions();
        this.region = new FallbackRegion(this, options);
        this.region.mount();
        return this.region;
      }

      clearRegions() {
        if (this.region !== null) {
          this.region.remove();
          this.region = null;
        }
      }

      refresh() {
        if (this.region !== null) {
          this.region.render();
        }
      }

      destroy() {
        this.clearRegions();
      }
    }

    return {
      create() {
        return new FallbackRegionsPlugin();
      },
    };
  }

  const WaveSurferFallback = createWaveSurferFallback();
  const RegionsFallback = createRegionsFallback();

  class BlindUpApp {
    constructor() {
      this.elements = {
        pageTitle: document.getElementById("page-title"),
        pageSongCount: document.getElementById("page-song-count"),
        pageSongCountValue: document.getElementById("page-song-count-value"),
        homeLayout: document.getElementById("home-layout"),
        homeBlindtestList: document.getElementById("home-blindtest-list"),
        homeBlindtestCount: document.getElementById("home-blindtest-count"),
        homeBlindtestCountValue: document.getElementById("home-blindtest-count-value"),
        openScanButton: document.getElementById("open-scan-button"),
        openAudioTagEditorButton: document.getElementById("open-audio-tag-editor-button"),
        importBlindtestJsonButton: document.getElementById("import-blindtest-json-button"),
        newBlindtestButton: document.getElementById("new-blindtest-button"),
        deleteBlindtestModal: document.getElementById("delete-blindtest-modal"),
        closeDeleteBlindtestModalButton: document.getElementById(
          "close-delete-blindtest-modal-button"
        ),
        deleteBlindtestModalCopy: document.getElementById("delete-blindtest-modal-copy"),
        cancelDeleteBlindtestButton: document.getElementById("cancel-delete-blindtest-button"),
        confirmDeleteBlindtestButton: document.getElementById(
          "confirm-delete-blindtest-button"
        ),
        scanLayout: document.getElementById("scan-layout"),
        scanRootPath: document.getElementById("scan-root-path"),
        scanLightButton: document.getElementById("scan-light-button"),
        scanHeavyButton: document.getElementById("scan-heavy-button"),
        scanSongListButton: document.getElementById("scan-song-list-button"),
        scanSongListStatus: document.getElementById("scan-song-list-status"),
        scanBackButton: document.getElementById("scan-back-button"),
        scanStatus: document.getElementById("scan-status"),
        scanError: document.getElementById("scan-error"),
        scanAddedCount: document.getElementById("scan-added-count"),
        scanRemovedCount: document.getElementById("scan-removed-count"),
        scanImpactEmpty: document.getElementById("scan-impact-empty"),
        scanImpactList: document.getElementById("scan-impact-list"),
        audioTagEditorLayout: document.getElementById("audio-tag-editor-layout"),
        audioTagLibraryRoot: document.getElementById("audio-tag-library-root"),
        audioTagApplyTagsButton: document.getElementById("audio-tag-apply-tags-button"),
        audioTagSaveButton: document.getElementById("audio-tag-save-button"),
        audioTagBackButton: document.getElementById("audio-tag-back-button"),
        audioTagSaveStatus: document.getElementById("audio-tag-save-status"),
        audioTagFolderTree: document.getElementById("audio-tag-folder-tree"),
        audioTagSelectedFolderName: document.getElementById("audio-tag-selected-folder-name"),
        audioTagEmptyState: document.getElementById("audio-tag-empty-state"),
        audioTagTableBody: document.getElementById("audio-tag-table-body"),
        audioTagApplyModal: document.getElementById("audio-tag-apply-modal"),
        closeAudioTagApplyModalButton: document.getElementById(
          "close-audio-tag-apply-modal-button"
        ),
        audioTagApplyModalCopy: document.getElementById("audio-tag-apply-modal-copy"),
        cancelAudioTagApplyButton: document.getElementById("cancel-audio-tag-apply-button"),
        confirmAudioTagApplyButton: document.getElementById("confirm-audio-tag-apply-button"),
        title: document.getElementById("blindtest-title"),
        toggleLibraryButton: document.getElementById("toggle-library-button"),
        saveButton: document.getElementById("save-button"),
        exportJsonButton: document.getElementById("export-json-button"),
        importJsonSongsButton: document.getElementById("import-json-songs-button"),
        launchButton: document.getElementById("launch-button"),
        backButton: document.getElementById("back-button"),
        gameMode: Array.from(document.querySelectorAll('input[name="game-mode"]')),
        prePlayDelay: document.getElementById("pre-play-delay"),
        autoEnabledDefault: document.getElementById("auto-enabled-default"),
        hintsEnabledDefault: document.getElementById("hints-enabled-default"),
        answerTimerEnabled: document.getElementById("answer-timer-enabled"),
        answerDuration: document.getElementById("answer-duration"),
        round3StepDurations: document.getElementById("round3-step-durations"),
        round3StepGap: document.getElementById("round3-step-gap"),
        round3ProgressionMode: Array.from(
          document.querySelectorAll('input[name="round3-progression-mode"]')
        ),
        showRoundOrderButton: document.getElementById("show-round-order-button"),
        editorLayout: document.querySelector(".editor-layout"),
        addSongButton: document.getElementById("add-song-button"),
        songList: document.getElementById("song-list"),
        editorPrevSongButton: document.getElementById("editor-prev-song-button"),
        editorNextSongButton: document.getElementById("editor-next-song-button"),
        songEditorContent: document.getElementById("song-editor-content"),
        metadataForm: document.getElementById("song-metadata-form"),
        overrideTitle: document.getElementById("override-title"),
        overrideArtist: document.getElementById("override-artist"),
        overrideAlbum: document.getElementById("override-album"),
        overrideYear: document.getElementById("override-year"),
        overrideGenre: document.getElementById("override-genre"),
        overrideBackground: document.getElementById("override-background"),
        clearBackgroundButton: document.getElementById("clear-background-button"),
        previewBackgroundButton: document.getElementById("preview-background-button"),
        toggleBackgroundPanelButton: document.getElementById("toggle-background-panel-button"),
        customHint: document.getElementById("custom-hint"),
        coverDisplayStatus: document.getElementById("cover-display-status"),
        coverDisplayImage: document.getElementById("cover-display-image"),
        libraryPanel: document.querySelector(".library-panel"),
        closeLibraryButton: document.getElementById("close-library-button"),
        librarySearch: document.getElementById("library-search"),
        libraryList: document.getElementById("library-list"),
        backgroundsPanel: document.querySelector(".backgrounds-panel"),
        closeBackgroundPanelButton: document.getElementById("close-background-panel-button"),
        backgroundGallery: document.getElementById("background-gallery"),
        removeSongModal: document.getElementById("remove-song-modal"),
        closeRemoveSongModalButton: document.getElementById(
          "close-remove-song-modal-button"
        ),
        removeSongModalCopy: document.getElementById("remove-song-modal-copy"),
        cancelRemoveSongButton: document.getElementById("cancel-remove-song-button"),
        confirmRemoveSongButton: document.getElementById("confirm-remove-song-button"),
        backgroundPreviewModal: document.getElementById("background-preview-modal"),
        closeBackgroundPreviewModalButton: document.getElementById(
          "close-background-preview-modal-button"
        ),
        backgroundPreviewImage: document.getElementById("background-preview-image"),
        closeBackgroundPreviewFooterButton: document.getElementById(
          "close-background-preview-footer-button"
        ),
        applyBackgroundToAllButton: document.getElementById("apply-background-to-all-button"),
        applyBackgroundModal: document.getElementById("apply-background-modal"),
        closeApplyBackgroundModalButton: document.getElementById(
          "close-apply-background-modal-button"
        ),
        applyBackgroundModalCopy: document.getElementById("apply-background-modal-copy"),
        cancelApplyBackgroundButton: document.getElementById("cancel-apply-background-button"),
        confirmApplyBackgroundButton: document.getElementById("confirm-apply-background-button"),
        roundOrderModal: document.getElementById("round-order-modal"),
        closeRoundOrderModalButton: document.getElementById("close-round-order-modal-button"),
        closeRoundOrderFooterButton: document.getElementById("close-round-order-footer-button"),
        shuffleRoundOrderButton: document.getElementById("shuffle-round-order-button"),
        roundOrderText: document.getElementById("round-order-text"),
        error: document.getElementById("audio-error"),
        waveform: document.getElementById("waveform"),
        waveWrap: document.getElementById("waveWrap"),
        playPause: document.getElementById("play-pause-button"),
        zoomOut: document.getElementById("zoom-out-button"),
        zoomIn: document.getElementById("zoom-in-button"),
        zoomReset: document.getElementById("zoom-reset-button"),
        mark: document.getElementById("mark-button"),
        selectAll: document.getElementById("select-all-button"),
        reset: document.getElementById("reset-selection-button"),
        currentTime: document.getElementById("current-time"),
        startTime: document.getElementById("start-time"),
        endTime: document.getElementById("end-time"),
        duration: document.getElementById("selection-duration"),
      };
      this.playerElements = {
        layout: document.getElementById("player-layout"),
        overlay: document.querySelector(".player-overlay"),
        stage: document.querySelector(".player-stage"),
        backButton: document.getElementById("player-back-button"),
        autoButton: document.getElementById("player-auto-button"),
        hintsButton: document.getElementById("player-hints-button"),
        prevButton: document.getElementById("player-prev-button"),
        playPauseButton: document.getElementById("player-play-pause-button"),
        nextButton: document.getElementById("player-next-button"),
        stepButton: document.getElementById("player-step-button"),
        background: document.getElementById("player-background"),
        roundLabel: document.getElementById("player-round-label"),
        position: document.getElementById("player-position"),
        panelLabel: document.getElementById("player-panel-label"),
        mainTitle: document.getElementById("player-main-title"),
        stageMetaHost: document.getElementById("player-stage-meta-host"),
        countdown: document.getElementById("player-countdown"),
        error: document.getElementById("player-error"),
        hints: document.getElementById("player-hints"),
        answerHost: document.getElementById("player-answer-host"),
        exitModal: document.getElementById("player-exit-modal"),
        closeExitModalButton: document.getElementById("close-player-exit-modal-button"),
        cancelExitButton: document.getElementById("cancel-player-exit-button"),
        confirmExitButton: document.getElementById("confirm-player-exit-button"),
      };
      this.page = document.body.dataset.page || "home";
      this.pageBlindtestId = numberOrNull(document.body.dataset.blindtestId);
      this.editorMode = document.body.dataset.editorMode || "";
      this.currentView = this.page;
      this.homeBlindtests = [];
      this.pendingDeleteBlindtestId = null;
      this.deleteBlindtestReturnFocus = null;
      this.scanState = { status: "idle", mode: null, summary: null, error: null };
      this.scanSongListState = { message: "", error: false, busy: false };
      this.scanPollInterval = null;
      this.latestScanSummaryKey = "";
      this.audioTagEditor = this.createAudioTagEditorState();
      this.audioTagApplyReturnFocus = null;
      this.librarySongs = [];
      this.librarySongMap = new Map();
      this.librarySongPathMap = new Map();
      this.backgroundGallery = this.readBackgroundGallery();
      this.activeSidebarPanel = null;
      this.pendingRemoveSlotId = null;
      this.blindtest = this.createDefaultBlindtest();
      this.activeSlotId = null;
      this.nextSlotId = 1;
      this.currentZoom = DEFAULT_ZOOM;
      this.pendingStart = null;
      this.selectionEnd = null;
      this.currentLoadedSongId = null;
      this.wavesurfer = null;
      this.regions = null;
      this.waveSurferLib = window.WaveSurfer || WaveSurferFallback;
      this.regionsLib = window.Regions || RegionsFallback;
      this.waveLibraryPromise = null;
      this.playerState = null;
      this.playerHistory = [];
      this.playerSongs = [];
      this.playerOrders = { 1: [], 2: [], 3: [] };
      this.playerPanelToken = 0;
      this.playerHintDefinitions = [];
      this.playerHintRevealCount = 0;
      this.playerCountdownInterval = null;
      this.playerHintInterval = null;
      this.playerPrePlayTimeout = null;
      this.playerAutoTimeout = null;
      this.playerAudio = new Audio();
      this.playerAudio.preload = "auto";
      this.playerAudioCleanup = null;
      this.playerReverseSource = null;
      this.playerAudioContext = null;
      this.playerExitReturnFocus = null;
      this.playerAnswerElements = null;
      this.playerTeaserSession = null;
      this.roundOrderReturnFocus = null;
      this.applyBackgroundReturnFocus = null;
      window.addEventListener("resize", () => {
        if (this.page === "editor" && this.wavesurfer !== null) {
          this.resetZoom();
        }
      });
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") {
          return;
        }
        if (this.pendingDeleteBlindtestId !== null) {
          this.hideDeleteBlindtestModal();
        }
        if (this.pendingRemoveSlotId !== null) {
          this.hideRemoveSongModal();
        }
        if (
          this.elements.audioTagApplyModal !== null &&
          !this.elements.audioTagApplyModal.hidden
        ) {
          this.hideAudioTagApplyModal();
        }
        if (
          this.elements.backgroundPreviewModal !== null &&
          !this.elements.backgroundPreviewModal.hidden
        ) {
          this.hideBackgroundPreviewModal();
        }
        if (
          this.elements.applyBackgroundModal !== null &&
          !this.elements.applyBackgroundModal.hidden
        ) {
          this.hideApplyBackgroundModal();
        }
        if (
          this.elements.roundOrderModal !== null &&
          !this.elements.roundOrderModal.hidden
        ) {
          this.hideRoundOrderModal();
        }
      });
      document.addEventListener("keydown", (event) => this.handleEditorKeydown(event));
      this.bindHome();
      this.bindAudioTagEditor();
      this.bindForm();
      this.bindPlayerControls();
      if (this.page === "editor") {
        this.showEditorEmpty();
        this.setWaveformControlsDisabled(true);
        this.setSidebarPanel(null);
      }
    }

    readBackgroundGallery() {
      const dataNode = document.getElementById("background-gallery-data");
      if (dataNode === null) {
        return [];
      }
      try {
        const payload = JSON.parse(dataNode.textContent || "[]");
        return Array.isArray(payload) ? payload : [];
      } catch (error) {
        console.error("Invalid background gallery payload", error);
        return [];
      }
    }

    createAudioTagEditorState() {
      const rootPath =
        normalizeText(this.elements.audioTagLibraryRoot && this.elements.audioTagLibraryRoot.value) ||
        "/music-library";
      return {
        rootPath,
        songs: [],
        tree: null,
        selectedFolderPath: rootPath,
        selectedSongId: null,
        drafts: new Map(),
        dirtySongIds: new Set(),
        statusMessage: "",
        statusError: false,
        loadingFolders: false,
        loadingSongs: false,
        savingSongs: false,
      };
    }

    createDefaultBlindtest() {
      return {
        id: null,
        title: "",
        background_image: null,
        game_mode: "blind_test",
        pre_play_delay_sec: 0,
        auto_enabled_default: false,
        hints_enabled_default: true,
        answer_timer_enabled: false,
        answer_duration_sec: 10,
        round3_step_durations: "0.5,1,1.5,2,3,4,5",
        round3_step_gap_sec: 3,
        round3_progression_mode: "fixed_start",
        round2_song_order: [],
        round3_song_order: [],
        songs: [],
      };
    }

    normalizeRoundOrder(order) {
      if (!Array.isArray(order)) {
        return [];
      }

      const normalized = [];
      const seen = new Set();
      for (const value of order) {
        const slotId = numberOrNull(value);
        if (!Number.isInteger(slotId) || seen.has(slotId)) {
          continue;
        }
        seen.add(slotId);
        normalized.push(slotId);
      }
      return normalized;
    }

    mergeRoundOrder(order, slotIds, shuffleNewEntries = true) {
      const validIds = new Set(slotIds);
      const merged = [];
      const seen = new Set();
      for (const slotId of this.normalizeRoundOrder(order)) {
        if (!validIds.has(slotId) || seen.has(slotId)) {
          continue;
        }
        seen.add(slotId);
        merged.push(slotId);
      }

      const missing = slotIds.filter((slotId) => !seen.has(slotId));
      return merged.concat(shuffleNewEntries ? shuffleList(missing) : missing);
    }

    shuffleBlindupRoundOrders() {
      const slotIds = this.blindtest.songs.map((slot) => slot.slot_id);
      this.blindtest.round2_song_order = shuffleList(slotIds);
      this.blindtest.round3_song_order = shuffleList(slotIds);
    }

    syncBlindupRoundOrders(options = {}) {
      const { regenerate = false } = options;
      const slotIds = this.blindtest.songs.map((slot) => slot.slot_id);
      if (this.blindtest.game_mode !== "blindup") {
        this.blindtest.round2_song_order = this.mergeRoundOrder(
          this.blindtest.round2_song_order,
          slotIds,
          false
        );
        this.blindtest.round3_song_order = this.mergeRoundOrder(
          this.blindtest.round3_song_order,
          slotIds,
          false
        );
        return;
      }

      if (regenerate) {
        this.shuffleBlindupRoundOrders();
        return;
      }

      this.blindtest.round2_song_order = this.mergeRoundOrder(
        this.blindtest.round2_song_order,
        slotIds
      );
      this.blindtest.round3_song_order = this.mergeRoundOrder(
        this.blindtest.round3_song_order,
        slotIds
      );
    }

    async ensureWaveLibraries() {
      if (
        this.waveSurferLib !== WaveSurferFallback &&
        this.regionsLib !== RegionsFallback
      ) {
        return;
      }

      if (this.waveLibraryPromise === null) {
        this.waveLibraryPromise = Promise.all([
          import("https://unpkg.com/wavesurfer.js@7/dist/wavesurfer.esm.js").catch(
            () => null
          ),
          import(
            "https://unpkg.com/wavesurfer.js@7/dist/plugins/regions.esm.js"
          ).catch(() => null),
        ]).then(([waveModule, regionsModule]) => {
          const waveFactory = pickFactory(
            waveModule && waveModule.default,
            waveModule && waveModule.WaveSurfer,
            waveModule
          );
          const regionsFactory = pickFactory(
            regionsModule && regionsModule.default,
            regionsModule && regionsModule.RegionsPlugin,
            regionsModule
          );
          if (waveFactory !== null) {
            this.waveSurferLib = waveFactory;
          }
          if (regionsFactory !== null) {
            this.regionsLib = regionsFactory;
          }
        });
      }

      await this.waveLibraryPromise;
    }

    bindHome() {
      if (this.elements.openScanButton !== null) {
        this.elements.openScanButton.addEventListener("click", () => {
          this.showScanView();
        });
      }
      if (this.elements.openAudioTagEditorButton !== null) {
        this.elements.openAudioTagEditorButton.addEventListener("click", () => {
          this.showAudioTagEditorView();
        });
      }
      if (this.elements.importBlindtestJsonButton !== null) {
        this.elements.importBlindtestJsonButton.addEventListener("click", () => {
          this.importBlindtestFromJson().catch(() => {});
        });
      }
      if (this.elements.newBlindtestButton !== null) {
        this.elements.newBlindtestButton.addEventListener("click", () => {
          this.startNewBlindtest();
        });
      }
      if (this.elements.deleteBlindtestModal !== null) {
        this.elements.deleteBlindtestModal.addEventListener("click", (event) => {
          const action = event.target.closest("[data-action='close']");
          if (action !== null || event.target === this.elements.deleteBlindtestModal) {
            this.hideDeleteBlindtestModal();
          }
        });
      }
      if (this.elements.closeDeleteBlindtestModalButton !== null) {
        this.elements.closeDeleteBlindtestModalButton.addEventListener("click", () => {
          this.hideDeleteBlindtestModal();
        });
      }
      if (this.elements.cancelDeleteBlindtestButton !== null) {
        this.elements.cancelDeleteBlindtestButton.addEventListener("click", () => {
          this.hideDeleteBlindtestModal();
        });
      }
      if (this.elements.confirmDeleteBlindtestButton !== null) {
        this.elements.confirmDeleteBlindtestButton.addEventListener("click", () => {
          this.confirmDeleteBlindtest().catch(() => {});
        });
      }
      if (this.elements.scanLightButton !== null) {
        this.elements.scanLightButton.addEventListener("click", () => {
          this.handleScanAction("light").catch(() => {});
        });
      }
      if (this.elements.scanHeavyButton !== null) {
        this.elements.scanHeavyButton.addEventListener("click", () => {
          this.handleScanAction("update").catch(() => {});
        });
      }
      if (this.elements.scanSongListButton !== null) {
        this.elements.scanSongListButton.addEventListener("click", () => {
          this.handleSongListExport().catch(() => {});
        });
      }
      if (this.elements.scanBackButton !== null) {
        this.elements.scanBackButton.addEventListener("click", () => {
          this.stopScanPolling();
          this.showHomeView();
        });
      }
    }

    bindAudioTagEditor() {
      if (this.elements.audioTagApplyTagsButton !== null) {
        this.elements.audioTagApplyTagsButton.addEventListener("click", () => {
          this.showAudioTagApplyModal();
        });
      }
      if (this.elements.audioTagBackButton !== null) {
        this.elements.audioTagBackButton.addEventListener("click", () => {
          this.showHomeView();
        });
      }
      if (this.elements.audioTagSaveButton !== null) {
        this.elements.audioTagSaveButton.addEventListener("click", () => {
          this.saveAudioTagChanges();
        });
      }
      if (this.elements.audioTagApplyModal !== null) {
        this.elements.audioTagApplyModal.addEventListener("click", (event) => {
          const action = event.target.closest("[data-action='close']");
          if (action !== null || event.target === this.elements.audioTagApplyModal) {
            this.hideAudioTagApplyModal();
          }
        });
      }
      if (this.elements.closeAudioTagApplyModalButton !== null) {
        this.elements.closeAudioTagApplyModalButton.addEventListener("click", () => {
          this.hideAudioTagApplyModal();
        });
      }
      if (this.elements.cancelAudioTagApplyButton !== null) {
        this.elements.cancelAudioTagApplyButton.addEventListener("click", () => {
          this.hideAudioTagApplyModal();
        });
      }
      if (this.elements.confirmAudioTagApplyButton !== null) {
        this.elements.confirmAudioTagApplyButton.addEventListener("click", () => {
          this.confirmApplyAudioTags();
        });
      }
    }

    bindForm() {
      if (this.elements.title === null) {
        return;
      }

      this.elements.title.addEventListener("input", () => {
        this.blindtest.title = this.elements.title.value;
      });
      for (const input of this.elements.gameMode) {
        input.addEventListener("change", () => {
          if (input.checked) {
            const previousMode = this.blindtest.game_mode;
            this.blindtest.game_mode = input.value;
            if (input.value === "blindup") {
              this.syncBlindupRoundOrders({
                regenerate: previousMode !== "blindup",
              });
            }
            this.renderSettings();
          }
        });
      }
      this.elements.prePlayDelay.addEventListener("input", () => {
        this.blindtest.pre_play_delay_sec = numberOrNull(this.elements.prePlayDelay.value) ?? 0;
      });
      this.elements.autoEnabledDefault.addEventListener("change", () => {
        this.blindtest.auto_enabled_default = this.elements.autoEnabledDefault.checked;
      });
      this.elements.hintsEnabledDefault.addEventListener("change", () => {
        this.blindtest.hints_enabled_default = this.elements.hintsEnabledDefault.checked;
      });
      this.elements.answerTimerEnabled.addEventListener("change", () => {
        this.blindtest.answer_timer_enabled = this.elements.answerTimerEnabled.checked;
      });
      this.elements.answerDuration.addEventListener("input", () => {
        this.blindtest.answer_duration_sec = numberOrNull(this.elements.answerDuration.value) ?? 0;
      });
      this.elements.round3StepDurations.addEventListener("input", () => {
        this.blindtest.round3_step_durations = this.elements.round3StepDurations.value;
      });
      this.elements.round3StepGap.addEventListener("input", () => {
        this.blindtest.round3_step_gap_sec = numberOrNull(this.elements.round3StepGap.value) ?? 0;
      });
      for (const input of this.elements.round3ProgressionMode) {
        input.addEventListener("change", () => {
          if (input.checked) {
            this.blindtest.round3_progression_mode = input.value;
          }
        });
      }
      this.elements.saveButton.addEventListener("click", () => {
        this.saveBlindtest().catch(() => {});
      });
      if (this.elements.exportJsonButton !== null) {
        this.elements.exportJsonButton.addEventListener("click", () => {
          this.exportBlindtestJson().catch(() => {});
        });
      }
      if (this.elements.importJsonSongsButton !== null) {
        this.elements.importJsonSongsButton.addEventListener("click", () => {
          this.importSongsFromJson().catch(() => {});
        });
      }
      if (this.elements.showRoundOrderButton !== null) {
        this.elements.showRoundOrderButton.addEventListener("click", () => {
          this.showRoundOrderModal();
        });
      }
      this.elements.toggleLibraryButton.addEventListener("click", () => {
        this.toggleSidebarPanel("library");
      });
      this.elements.launchButton.addEventListener("click", () => {
        this.launchPlayer();
      });
      this.elements.backButton.addEventListener("click", () => {
        this.showHomeView();
      });
      this.elements.addSongButton.addEventListener("click", () => {
        this.appendPendingSlot();
      });
      this.elements.editorPrevSongButton.addEventListener("click", () => {
        this.selectAdjacentSlot(-1);
      });
      this.elements.editorNextSongButton.addEventListener("click", () => {
        this.selectAdjacentSlot(1);
      });
      this.elements.closeLibraryButton.addEventListener("click", () => {
        this.setSidebarPanel(null);
      });
      this.elements.previewBackgroundButton.addEventListener("click", () => {
        this.showBackgroundPreviewModal();
      });
      this.elements.clearBackgroundButton.addEventListener("click", () => {
        this.clearBackgroundSelection();
      });
      this.elements.toggleBackgroundPanelButton.addEventListener("click", () => {
        this.toggleSidebarPanel("backgrounds");
      });
      this.elements.closeBackgroundPanelButton.addEventListener("click", () => {
        this.setSidebarPanel(null);
      });
      this.elements.removeSongModal.addEventListener("click", (event) => {
        const action = event.target.closest("[data-action='close']");
        if (action !== null || event.target === this.elements.removeSongModal) {
          this.hideRemoveSongModal();
        }
      });
      this.elements.closeRemoveSongModalButton.addEventListener("click", () => {
        this.hideRemoveSongModal();
      });
      this.elements.cancelRemoveSongButton.addEventListener("click", () => {
        this.hideRemoveSongModal();
      });
      this.elements.confirmRemoveSongButton.addEventListener("click", () => {
        this.confirmRemoveSlot();
      });
      this.elements.backgroundPreviewModal.addEventListener("click", (event) => {
        const action = event.target.closest("[data-action='close']");
        if (
          action !== null ||
          event.target === this.elements.backgroundPreviewModal ||
          event.target === this.elements.backgroundPreviewImage
        ) {
          this.hideBackgroundPreviewModal();
        }
      });
      this.elements.closeBackgroundPreviewModalButton.addEventListener("click", () => {
        this.hideBackgroundPreviewModal();
      });
      if (this.elements.closeBackgroundPreviewFooterButton !== null) {
        this.elements.closeBackgroundPreviewFooterButton.addEventListener("click", () => {
          this.hideBackgroundPreviewModal();
        });
      }
      if (this.elements.applyBackgroundToAllButton !== null) {
        this.elements.applyBackgroundToAllButton.addEventListener("click", () => {
          this.showApplyBackgroundModal();
        });
      }
      if (this.elements.applyBackgroundModal !== null) {
        this.elements.applyBackgroundModal.addEventListener("click", (event) => {
          const action = event.target.closest("[data-action='close']");
          if (action !== null || event.target === this.elements.applyBackgroundModal) {
            this.hideApplyBackgroundModal();
          }
        });
      }
      if (this.elements.closeApplyBackgroundModalButton !== null) {
        this.elements.closeApplyBackgroundModalButton.addEventListener("click", () => {
          this.hideApplyBackgroundModal();
        });
      }
      if (this.elements.cancelApplyBackgroundButton !== null) {
        this.elements.cancelApplyBackgroundButton.addEventListener("click", () => {
          this.hideApplyBackgroundModal();
        });
      }
      if (this.elements.confirmApplyBackgroundButton !== null) {
        this.elements.confirmApplyBackgroundButton.addEventListener("click", () => {
          this.confirmApplyBackgroundToAll();
        });
      }
      if (this.elements.roundOrderModal !== null) {
        this.elements.roundOrderModal.addEventListener("click", (event) => {
          const action = event.target.closest("[data-action='close']");
          if (action !== null || event.target === this.elements.roundOrderModal) {
            this.hideRoundOrderModal();
          }
        });
      }
      if (this.elements.closeRoundOrderModalButton !== null) {
        this.elements.closeRoundOrderModalButton.addEventListener("click", () => {
          this.hideRoundOrderModal();
        });
      }
      if (this.elements.closeRoundOrderFooterButton !== null) {
        this.elements.closeRoundOrderFooterButton.addEventListener("click", () => {
          this.hideRoundOrderModal();
        });
      }
      if (this.elements.shuffleRoundOrderButton !== null) {
        this.elements.shuffleRoundOrderButton.addEventListener("click", () => {
          this.shuffleBlindupRoundOrders();
          this.renderRoundOrderModal();
        });
      }
      this.elements.librarySearch.addEventListener("input", () => this.renderLibrary());
      this.elements.metadataForm.addEventListener("input", (event) => {
        this.handleMetadataInput(event);
      });
      this.elements.playPause.addEventListener("click", () => {
        if (this.wavesurfer !== null) {
          this.wavesurfer.playPause();
        }
      });
      this.elements.zoomOut.addEventListener("click", () => this.setZoom(this.currentZoom / ZOOM_STEP));
      this.elements.zoomIn.addEventListener("click", () => this.setZoom(this.currentZoom * ZOOM_STEP));
      this.elements.zoomReset.addEventListener("click", () => this.resetZoom());
      this.elements.mark.addEventListener("click", () => this.handleMark());
      this.elements.selectAll.addEventListener("click", () => this.handleSelectAll());
      this.elements.reset.addEventListener("click", () => this.resetSelection());
    }

    bindPlayerControls() {
      if (this.playerElements.backButton !== null) {
        this.playerElements.backButton.addEventListener("click", () => this.openPlayerExitModal());
      }
      if (this.playerElements.autoButton !== null) {
        this.playerElements.autoButton.addEventListener("click", () => this.togglePlayerAuto());
      }
      if (this.playerElements.hintsButton !== null) {
        this.playerElements.hintsButton.addEventListener("click", () => this.togglePlayerHints());
      }
      if (this.playerElements.prevButton !== null) {
        this.playerElements.prevButton.addEventListener("click", () => this.handlePlayerPrevious());
      }
      if (this.playerElements.playPauseButton !== null) {
        this.playerElements.playPauseButton.addEventListener("click", () =>
          this.togglePlayerPlayback()
        );
      }
      if (this.playerElements.nextButton !== null) {
        this.playerElements.nextButton.addEventListener("click", () => this.handlePlayerNext());
      }
      if (this.playerElements.stepButton !== null) {
        this.playerElements.stepButton.addEventListener("click", () => this.advanceRound3Step());
      }
      if (this.playerElements.exitModal !== null) {
        this.playerElements.exitModal.addEventListener("click", (event) => {
          const action = event.target.closest("[data-action='close']");
          if (action !== null || event.target === this.playerElements.exitModal) {
            this.closePlayerExitModal();
          }
        });
      }
      if (this.playerElements.closeExitModalButton !== null) {
        this.playerElements.closeExitModalButton.addEventListener("click", () => {
          this.closePlayerExitModal();
        });
      }
      if (this.playerElements.cancelExitButton !== null) {
        this.playerElements.cancelExitButton.addEventListener("click", () => {
          this.closePlayerExitModal();
        });
      }
      if (this.playerElements.confirmExitButton !== null) {
        this.playerElements.confirmExitButton.addEventListener("click", () => {
          this.confirmPlayerExit();
        });
      }
      document.addEventListener("keydown", (event) => this.handlePlayerKeydown(event));
    }

    async init() {
      if (this.page === "home") {
        await this.refreshBlindtests();
        return;
      }

      if (this.page === "scan") {
        await this.refreshScanStatus();
        if (this.scanState.status === "running" || this.scanState.status === "stopping") {
          this.startScanPolling();
        }
        return;
      }

      if (this.page === "audio-tags") {
        await this.loadAudioTagFolders();
        await this.loadAudioTagSongs(this.audioTagEditor.selectedFolderPath);
        this.renderAudioTagEditor();
        return;
      }

      if (this.page === "editor") {
        await this.loadSongs();
        await this.loadEditorBlindtest();
        this.renderEditorPage();
        return;
      }

      if (this.page === "player") {
        await this.loadSongs();
        this.initPlayerFromStorage();
      }
    }

    async loadSongs() {
      const response = await fetch("/api/songs");
      const payload = await response.json();
      this.librarySongs = payload.songs || [];
      this.librarySongMap = new Map(this.librarySongs.map((song) => [song.id, song]));
      this.librarySongPathMap = new Map(
        this.librarySongs
          .filter((song) => normalizeText(song.file_path))
          .map((song) => [normalizeText(song.file_path), song])
      );
    }

    async ensureSongsLoaded() {
      if (this.librarySongMap.size > 0 || this.librarySongs.length > 0) {
        return;
      }
      await this.loadSongs();
    }

    async loadEditorBlindtest() {
      const restoredDraft = this.consumeEditorDraftRestore();
      if (restoredDraft !== null) {
        this.hydrateBlindtest(restoredDraft);
        return;
      }

      if (Number.isFinite(this.pageBlindtestId)) {
        const response = await fetch(`/api/blindtest/${this.pageBlindtestId}`);
        const payload = await response.json();
        this.hydrateBlindtest(payload.blindtest);
        return;
      }

      this.hydrateBlindtest(null);
    }

    initPlayerFromStorage() {
      const playerDraft = readSessionJson(PLAYER_DRAFT_STORAGE_KEY);
      if (playerDraft === null) {
        this.renderPlayerDraftMissing();
        return;
      }

      this.hydrateBlindtest(playerDraft);
      this.playerSongs = this.buildPlayerSongs();
      this.playerOrders = {
        1: this.playerSongs.slice(),
        2: this.buildPlayerRoundOrder(
          this.playerSongs,
          this.blindtest.round2_song_order
        ),
        3: this.buildPlayerRoundOrder(
          this.playerSongs,
          this.blindtest.round3_song_order
        ),
      };
      this.playerHistory = [];
      this.playerHintDefinitions = [];
      this.playerHintRevealCount = 0;
      this.playerState = {
        blindtest_id: this.blindtest.id,
        mode: this.blindtest.game_mode,
        current_round: 1,
        current_song_index: 0,
        panel: "waiting",
        auto_enabled: this.blindtest.auto_enabled_default,
        hints_visible: this.blindtest.hints_enabled_default,
        round3_step_index: 0,
      };
      this.showPlayerView();
      this.enterCurrentPlayerPanel();
    }

    renderEditorPage() {
      this.renderSettings();
      this.renderSongList();
      this.renderLibrary();
      this.renderBackgroundGallery();
      this.renderEditor();
    }

    toggleSidebarPanel(panelName) {
      this.setSidebarPanel(this.activeSidebarPanel === panelName ? null : panelName);
    }

    setSidebarPanel(panelName) {
      this.activeSidebarPanel =
        panelName === "library" || panelName === "backgrounds" ? panelName : null;
      const isLibraryVisible = this.activeSidebarPanel === "library";
      const isBackgroundsVisible = this.activeSidebarPanel === "backgrounds";
      if (this.elements.libraryPanel !== null) {
        this.elements.libraryPanel.hidden = !isLibraryVisible;
      }
      if (this.elements.backgroundsPanel !== null) {
        this.elements.backgroundsPanel.hidden = !isBackgroundsVisible;
      }
      if (this.elements.editorLayout !== null) {
        this.elements.editorLayout.classList.toggle(
          "sidebar-open",
          this.activeSidebarPanel !== null
        );
      }
      if (this.elements.toggleLibraryButton !== null) {
        this.elements.toggleLibraryButton.textContent = isLibraryVisible
          ? "Hide library"
          : "Show library";
        this.elements.toggleLibraryButton.classList.toggle("is-active", isLibraryVisible);
      }
      if (this.elements.toggleBackgroundPanelButton !== null) {
        this.elements.toggleBackgroundPanelButton.textContent = isBackgroundsVisible
          ? "Hide backgrounds"
          : "Show backgrounds";
        this.elements.toggleBackgroundPanelButton.classList.toggle(
          "is-active",
          isBackgroundsVisible
        );
      }
      if (this.wavesurfer !== null) {
        window.requestAnimationFrame(() => this.resetZoom());
      }
    }

    hydrateBlindtest(data) {
      const previousRound2Order = this.normalizeRoundOrder(
        this.blindtest && this.blindtest.round2_song_order
      );
      const previousRound3Order = this.normalizeRoundOrder(
        this.blindtest && this.blindtest.round3_song_order
      );
      this.blindtest = this.createDefaultBlindtest();
      if (data !== null && data !== undefined) {
        this.blindtest.id = data.id;
        this.blindtest.title = data.title || "";
        this.blindtest.background_image = normalizeText(data.background_image) || null;
        this.blindtest.game_mode = data.game_mode || "blind_test";
        this.blindtest.pre_play_delay_sec = data.pre_play_delay_sec ?? 0;
        this.blindtest.auto_enabled_default = Boolean(data.auto_enabled_default);
        this.blindtest.hints_enabled_default = Boolean(data.hints_enabled_default);
        this.blindtest.answer_timer_enabled = Boolean(data.answer_timer_enabled);
        this.blindtest.answer_duration_sec = data.answer_duration_sec ?? 10;
        this.blindtest.round3_step_durations =
          data.round3_step_durations || "0.5,1,1.5,2,3,4,5";
        this.blindtest.round3_step_gap_sec = data.round3_step_gap_sec ?? 3;
        this.blindtest.round3_progression_mode =
          data.round3_progression_mode || "fixed_start";
        this.blindtest.round2_song_order = this.normalizeRoundOrder(
          data.round2_song_order ?? previousRound2Order
        );
        this.blindtest.round3_song_order = this.normalizeRoundOrder(
          data.round3_song_order ?? previousRound3Order
        );
        this.blindtest.songs = (data.songs || []).map((song) => ({
          slot_id: song.id || this.nextSlotId++,
          song_id: song.song_id,
          order_index: song.order_index ?? 0,
          slot_status: song.slot_status || (song.song_id === null ? "missing" : "ok"),
          start_sec: song.start_sec,
          duration_sec: song.duration_sec,
          source_title: song.source_title || "",
          source_artist: song.source_artist || "",
          source_album: song.source_album || "",
          source_year: song.source_year ?? "",
          source_genre: song.source_genre || "",
          source_background: song.source_background || song.source_cover || "",
          override_title: song.override_title || "",
          override_artist: song.override_artist || "",
          override_album: song.override_album || "",
          override_year: song.override_year ?? "",
          override_genre: song.override_genre || "",
          override_background: song.override_background || song.override_cover || "",
          custom_hint: song.custom_hint || "",
        }));
        const maxSlotId = this.blindtest.songs.reduce(
          (current, song) => Math.max(current, song.slot_id),
          0
        );
        this.nextSlotId = Math.max(this.nextSlotId, maxSlotId + 1);
      }
      this.reindexSongs();
      this.activeSlotId = this.blindtest.songs.length > 0 ? this.blindtest.songs[0].slot_id : null;
    }

    isSlotMissing(slot) {
      return slot.slot_status === "missing";
    }

    isSlotPending(slot) {
      return slot.song_id === null && slot.slot_status === "pending";
    }

    getSlotSelectionCheckState(slot) {
      if (slot === null || this.isSlotPending(slot)) {
        return "pending";
      }

      const hasStart = Number.isFinite(slot.start_sec);
      const hasDuration = Number.isFinite(slot.duration_sec) && slot.duration_sec > 0;
      if (!hasStart || !hasDuration) {
        return "invalid";
      }

      return slot.duration_sec < 15 ? "warning" : "valid";
    }

    getSlotSource(slot) {
      const librarySource =
        slot.song_id === null ? null : this.librarySongMap.get(slot.song_id) || null;
      return {
        title: normalizeText(slot.source_title) || normalizeText(librarySource && librarySource.title),
        artist:
          normalizeText(slot.source_artist) || normalizeText(librarySource && librarySource.artist),
        album:
          normalizeText(slot.source_album) || normalizeText(librarySource && librarySource.album),
        year:
          slot.source_year !== "" && slot.source_year !== null && slot.source_year !== undefined
            ? slot.source_year
            : librarySource && librarySource.year,
        genre:
          normalizeText(slot.source_genre) || normalizeText(librarySource && librarySource.genre),
        background_image: normalizeText(slot.source_background),
        cover_path: normalizeText(librarySource && librarySource.cover_path),
      };
    }

    getSlotCoverPath(slot) {
      if (slot === null || slot.song_id === null) {
        return "";
      }
      const librarySource = this.librarySongMap.get(slot.song_id) || null;
      return normalizeText(librarySource && librarySource.cover_path) || "";
    }

    snapshotFromLibrarySong(songId) {
      const song = this.librarySongMap.get(songId) || null;
      return {
        source_title: normalizeText(song && song.title),
        source_artist: normalizeText(song && song.artist),
        source_album: normalizeText(song && song.album),
        source_year:
          song && song.year !== null && song.year !== undefined ? song.year : "",
        source_genre: normalizeText(song && song.genre),
        source_background: "",
      };
    }

    renderAll() {
      this.renderHome();
      this.renderScan();
      this.renderAudioTagEditor();
      this.renderSettings();
      this.renderSongList();
      this.renderLibrary();
      this.renderBackgroundGallery();
      this.renderEditor();
    }

    renderHome() {
      const list = this.elements.homeBlindtestList;
      list.innerHTML = "";
      const blindtests = this.homeBlindtests
        .slice()
        .sort((left, right) => blindtestUpdatedAtValue(right) - blindtestUpdatedAtValue(left));
      if (
        this.elements.homeBlindtestCount !== null &&
        this.elements.homeBlindtestCountValue !== null
      ) {
        this.elements.homeBlindtestCount.hidden = false;
        this.elements.homeBlindtestCountValue.textContent = String(blindtests.length);
      }
      if (blindtests.length === 0) {
        return;
      }

      for (const blindtest of blindtests) {
        const item = document.createElement("article");
        item.className = "home-blindtest-card action-tile";
        item.tabIndex = 0;
        item.setAttribute("role", "button");
        item.setAttribute("aria-label", `Open blindtest ${blindtest.title || "Untitled blindtest"}`);
        const songsCount =
          Number.isInteger(blindtest.songs_count) || typeof blindtest.songs_count === "number"
            ? blindtest.songs_count
            : 0;
        item.innerHTML = `
          <span class="home-blindtest-meta">
            <span class="home-blindtest-title">${this.escapeHtml(blindtest.title || "Untitled blindtest")}</span>
            <span class="home-blindtest-count">${this.escapeHtml(String(songsCount))} song${songsCount === 1 ? "" : "s"}</span>
            <span class="home-blindtest-updated">${this.escapeHtml(this.formatUpdatedAt(blindtest.updated_at))}</span>
          </span>
          <button class="button-danger button-compact home-blindtest-delete" type="button">Delete</button>
        `;
        const deleteButton = item.querySelector(".home-blindtest-delete");
        item.addEventListener("click", () => {
          this.openBlindtest(blindtest.id).catch(() => {});
        });
        item.addEventListener("keydown", (event) => {
          if (event.target !== item) {
            return;
          }
          if (event.key !== "Enter" && event.key !== " ") {
            return;
          }
          event.preventDefault();
          this.openBlindtest(blindtest.id).catch(() => {});
        });
        if (deleteButton !== null) {
          deleteButton.addEventListener("click", (event) => {
            event.stopPropagation();
            this.showDeleteBlindtestModal(blindtest, deleteButton);
          });
        }
        list.appendChild(item);
      }
    }

    showDeleteBlindtestModal(blindtest, triggerElement) {
      if (
        this.elements.deleteBlindtestModal === null ||
        this.elements.deleteBlindtestModalCopy === null ||
        this.elements.confirmDeleteBlindtestButton === null
      ) {
        return;
      }
      const title = blindtest && blindtest.title ? blindtest.title : "Untitled blindtest";
      this.pendingDeleteBlindtestId = blindtest.id;
      this.deleteBlindtestReturnFocus =
        triggerElement instanceof HTMLElement ? triggerElement : null;
      this.elements.deleteBlindtestModalCopy.textContent =
        `Delete "${title}" from local blindtests? This action cannot be undone.`;
      this.elements.confirmDeleteBlindtestButton.disabled = false;
      this.elements.deleteBlindtestModal.hidden = false;
      document.body.classList.add("modal-open");
      this.elements.confirmDeleteBlindtestButton.focus();
    }

    hideDeleteBlindtestModal() {
      this.pendingDeleteBlindtestId = null;
      if (this.elements.deleteBlindtestModal !== null) {
        this.elements.deleteBlindtestModal.hidden = true;
      }
      if (this.elements.confirmDeleteBlindtestButton !== null) {
        this.elements.confirmDeleteBlindtestButton.disabled = false;
      }
      document.body.classList.remove("modal-open");
      if (this.deleteBlindtestReturnFocus instanceof HTMLElement) {
        this.deleteBlindtestReturnFocus.focus();
      }
      this.deleteBlindtestReturnFocus = null;
    }

    async confirmDeleteBlindtest() {
      if (this.pendingDeleteBlindtestId === null) {
        return;
      }
      const blindtestId = this.pendingDeleteBlindtestId;
      if (this.elements.confirmDeleteBlindtestButton !== null) {
        this.elements.confirmDeleteBlindtestButton.disabled = true;
      }
      const response = await fetch(`/api/blindtest/${blindtestId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        if (this.elements.confirmDeleteBlindtestButton !== null) {
          this.elements.confirmDeleteBlindtestButton.disabled = false;
        }
        return;
      }
      this.hideDeleteBlindtestModal();
      await this.refreshBlindtests();
    }

    renderScan() {
      const state = this.scanState || {
        status: "idle",
        mode: null,
        summary: null,
        error: null,
      };
      const summary = state.summary || null;
      const isRunning = state.status === "running" || state.status === "stopping";
      const activeMode = state.mode || null;
      if (this.elements.scanLightButton !== null) {
        const isActive = isRunning && activeMode === "light";
        this.elements.scanLightButton.textContent = isActive ? "Stop scan" : "Scan";
        this.elements.scanLightButton.disabled = isRunning && !isActive;
        this.elements.scanLightButton.classList.toggle("button-danger", isActive);
        this.elements.scanLightButton.classList.toggle("button-primary", !isActive);
      }
      if (this.elements.scanHeavyButton !== null) {
        const isActive = isRunning && activeMode === "update";
        this.elements.scanHeavyButton.textContent = isActive ? "Stop scan" : "Scan + update";
        this.elements.scanHeavyButton.disabled = isRunning && !isActive;
        this.elements.scanHeavyButton.classList.toggle("button-danger", isActive);
        this.elements.scanHeavyButton.classList.toggle("button-secondary", !isActive);
      }
      if (this.elements.scanSongListButton !== null) {
        this.elements.scanSongListButton.disabled = this.scanSongListState.busy;
        this.elements.scanSongListButton.textContent = this.scanSongListState.busy
          ? "Creating..."
          : "Song list";
      }
      if (this.elements.scanSongListStatus !== null) {
        const message = normalizeText(this.scanSongListState.message);
        this.elements.scanSongListStatus.hidden = message === "";
        this.elements.scanSongListStatus.textContent = message;
        this.elements.scanSongListStatus.dataset.state = this.scanSongListState.error
          ? "error"
          : "success";
      }
      this.elements.scanStatus.textContent = this.formatScanStatus(
        state.status,
        activeMode || (summary && summary.scan_mode) || null
      );
      this.elements.scanStatus.dataset.state = normalizeText(state.error)
        ? "error"
        : state.status || "idle";
      this.elements.scanError.hidden = !normalizeText(state.error);
      this.elements.scanError.textContent = normalizeText(state.error);
      this.elements.scanAddedCount.textContent = String((summary && summary.added) || 0);
      this.elements.scanRemovedCount.textContent = String((summary && summary.removed) || 0);
      this.elements.scanImpactList.innerHTML = "";
      const impactedBlindtests = (summary && summary.impacted_blindtests) || [];
      this.elements.scanImpactEmpty.hidden = impactedBlindtests.length > 0;
      for (const blindtest of impactedBlindtests) {
        const item = document.createElement("div");
        item.className = "scan-impact-item";
        item.textContent = blindtest.title || `Blindtest ${blindtest.id}`;
        this.elements.scanImpactList.appendChild(item);
      }
    }

    async loadAudioTagFolders() {
      this.audioTagEditor.loadingFolders = true;
      this.audioTagEditor.statusMessage = "";
      this.audioTagEditor.statusError = false;
      try {
        const response = await fetch("/api/library/folders");
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.detail || `HTTP ${response.status}`);
        }
        const tree = payload.tree || null;
        const rootPath = normalizeText(payload.root_path) || this.audioTagEditor.rootPath;
        this.audioTagEditor.rootPath = rootPath;
        this.audioTagEditor.tree = tree;
        this.audioTagEditor.selectedFolderPath = this.audioTagTreeContainsPath(
          tree,
          this.audioTagEditor.selectedFolderPath
        )
          ? this.audioTagEditor.selectedFolderPath
          : rootPath;
        if (this.elements.audioTagLibraryRoot !== null) {
          this.elements.audioTagLibraryRoot.value = rootPath;
        }
        this.audioTagEditor.statusError = false;
      } catch (error) {
        this.audioTagEditor.tree = null;
        this.audioTagEditor.selectedFolderPath = this.audioTagEditor.rootPath;
        this.audioTagEditor.statusMessage =
          error instanceof Error ? error.message : "Unable to load library folders.";
        this.audioTagEditor.statusError = true;
      } finally {
        this.audioTagEditor.loadingFolders = false;
      }
    }

    async loadAudioTagSongs(folderPath) {
      this.audioTagEditor.loadingSongs = true;
      try {
        const params = new URLSearchParams();
        if (normalizeText(folderPath) !== "") {
          params.set("path", folderPath);
        }
        const queryString = params.toString();
        const response = await fetch(
          `/api/library/folder-songs${queryString ? `?${queryString}` : ""}`
        );
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.detail || `HTTP ${response.status}`);
        }
        this.audioTagEditor.songs = Array.isArray(payload.songs) ? payload.songs : [];
        this.audioTagEditor.selectedFolderPath =
          normalizeText(payload.folder_path) || folderPath;
        const normalizedFolderPath = normalizeText(this.audioTagEditor.selectedFolderPath);
        this.audioTagEditor.songs = this.audioTagEditor.songs
          .filter((song) => normalizeText(song.folder_path) !== normalizedFolderPath)
          .concat(Array.isArray(payload.songs) ? payload.songs : []);
        this.audioTagEditor.statusMessage = "";
        this.audioTagEditor.statusError = false;
      } catch (error) {
        this.audioTagEditor.statusMessage =
          error instanceof Error ? error.message : "Unable to load songs for this folder.";
        this.audioTagEditor.statusError = true;
      } finally {
        this.audioTagEditor.loadingSongs = false;
      }
    }

    audioTagTreeContainsPath(node, path) {
      if (node === null || typeof node !== "object") {
        return false;
      }
      if (normalizeText(node.path) === normalizeText(path)) {
        return true;
      }
      const children = Array.isArray(node.children) ? node.children : [];
      return children.some((child) => this.audioTagTreeContainsPath(child, path));
    }

    getAudioTagEditableFields() {
      return ["title", "artist", "album", "year", "genre"];
    }

    getAudioTagSongsForFolder(folderPath) {
      return this.audioTagEditor.songs.filter(
        (song) => normalizeText(song.folder_path) === normalizeText(folderPath)
      );
    }

    getAudioTagSongById(songId) {
      return this.audioTagEditor.songs.find((song) => song.id === songId) || null;
    }

    getSelectedAudioTagSong() {
      return this.getAudioTagSongById(this.audioTagEditor.selectedSongId);
    }

    getAudioTagSongDraft(songId) {
      return this.audioTagEditor.drafts.get(songId) || null;
    }

    getAudioTagRowValue(song, fieldName) {
      const draft = this.getAudioTagSongDraft(song.id);
      if (draft !== null && Object.hasOwn(draft, fieldName)) {
        return `${draft[fieldName] ?? ""}`;
      }
      return `${song[fieldName] ?? ""}`;
    }

    isAudioTagYearValid(value) {
      const normalized = normalizeText(value);
      return normalized === "" || /^[0-9]+$/.test(normalized);
    }

    isAudioTagDraftDirty(song, draft) {
      return this.getAudioTagEditableFields().some(
        (fieldName) => `${song[fieldName] ?? ""}` !== `${draft[fieldName] ?? ""}`
      );
    }

    updateAudioTagSaveButton() {
      const songsInFolder = this.getAudioTagSongsForFolder(
        this.audioTagEditor.selectedFolderPath
      );
      const hasSelectedRow = Number.isInteger(this.audioTagEditor.selectedSongId);
      if (this.elements.audioTagSaveButton !== null) {
        const hasDirtyRows = this.audioTagEditor.dirtySongIds.size > 0;
        const hasInvalidRows = Array.from(this.audioTagEditor.dirtySongIds).some((songId) => {
          const draft = this.getAudioTagSongDraft(songId);
          return draft !== null && !this.isAudioTagYearValid(draft.year);
        });
        this.elements.audioTagSaveButton.disabled =
          this.audioTagEditor.savingSongs || !hasDirtyRows || hasInvalidRows;
        this.elements.audioTagSaveButton.textContent = this.audioTagEditor.savingSongs
          ? "Saving..."
          : "Save changes";
      }
      if (this.elements.audioTagApplyTagsButton !== null) {
        this.elements.audioTagApplyTagsButton.disabled =
          this.audioTagEditor.loadingSongs ||
          this.audioTagEditor.savingSongs ||
          !hasSelectedRow ||
          songsInFolder.length < 2;
      }
      if (this.elements.audioTagSaveStatus !== null) {
        const message = normalizeText(this.audioTagEditor.statusMessage);
        this.elements.audioTagSaveStatus.hidden = message === "";
        this.elements.audioTagSaveStatus.textContent = message;
        this.elements.audioTagSaveStatus.dataset.state = this.audioTagEditor.statusError
          ? "error"
          : "success";
      }
    }

    updateAudioTagHeaderCount(count) {
      if (
        this.elements.pageSongCount === null ||
        this.elements.pageSongCountValue === null
      ) {
        return;
      }
      this.elements.pageSongCount.hidden = false;
      this.elements.pageSongCountValue.textContent = String(count);
    }

    updateAudioTagRowSelection() {
      if (this.elements.audioTagTableBody === null) {
        return;
      }
      const rows = this.elements.audioTagTableBody.querySelectorAll("tr[data-song-id]");
      for (const row of rows) {
        row.classList.toggle(
          "is-selected",
          Number(row.dataset.songId) === this.audioTagEditor.selectedSongId
        );
      }
    }

    renderAudioTagFolderNode(node) {
      if (this.elements.audioTagFolderTree === null) {
        return;
      }
      const directSongsCount =
        Number.isInteger(node.direct_audio_files) || typeof node.direct_audio_files === "number"
          ? Number(node.direct_audio_files)
          : this.getAudioTagSongsForFolder(node.path).length;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button-secondary audio-tag-folder-button";
      button.style.setProperty("--folder-depth", String(node.depth));
      if (node.path === this.audioTagEditor.selectedFolderPath) {
        button.classList.add("is-active");
      }
      button.innerHTML = `
        <span class="audio-tag-folder-name">${this.escapeHtml(node.name)}</span>
        <span class="audio-tag-folder-count">${this.escapeHtml(
          `${directSongsCount} song${directSongsCount === 1 ? "" : "s"}`
        )}</span>
      `;
      button.addEventListener("click", () => {
        this.setAudioTagFolder(node.path).catch(() => {});
      });
      this.elements.audioTagFolderTree.appendChild(button);

      for (const child of node.children) {
        this.renderAudioTagFolderNode(child);
      }
    }

    renderAudioTagTable() {
      if (
        this.elements.audioTagTableBody === null ||
        this.elements.audioTagEmptyState === null ||
        this.elements.audioTagSelectedFolderName === null
      ) {
        return;
      }

      const selectedFolder = this.audioTagEditor.selectedFolderPath;
      const songs = this.getAudioTagSongsForFolder(selectedFolder);
      this.elements.audioTagSelectedFolderName.textContent = selectedFolder;
      this.elements.audioTagEmptyState.hidden =
        this.audioTagEditor.loadingSongs || songs.length > 0;
      this.elements.audioTagEmptyState.textContent = this.audioTagEditor.loadingSongs
        ? "Loading songs..."
        : "No supported audio files are available directly inside this folder.";
      this.elements.audioTagTableBody.innerHTML = "";
      this.updateAudioTagHeaderCount(songs.length);

      if (this.audioTagEditor.loadingSongs) {
        return;
      }

      for (const song of songs) {
        const row = document.createElement("tr");
        row.tabIndex = 0;
        row.dataset.songId = String(song.id);
        if (song.id === this.audioTagEditor.selectedSongId) {
          row.classList.add("is-selected");
        }
        row.innerHTML = `
          <td data-readonly="true">${this.escapeHtml(song.file_name)}</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        `;
        row.addEventListener("click", () => {
          this.selectAudioTagRow(song.id);
        });
        row.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") {
            return;
          }
          event.preventDefault();
          this.selectAudioTagRow(song.id);
        });

        this.getAudioTagEditableFields().forEach((fieldName, index) => {
          const cell = row.children[index + 1];
          const input = document.createElement("input");
          input.type = fieldName === "year" ? "text" : "text";
          input.value = this.getAudioTagRowValue(song, fieldName);
          input.placeholder = fieldName === "year" ? "YYYY" : "";
          if (fieldName === "year") {
            input.inputMode = "numeric";
            input.classList.add("audio-tag-year-input");
            input.classList.toggle("is-invalid", !this.isAudioTagYearValid(input.value));
          }
          input.addEventListener("focus", () => {
            this.selectAudioTagRow(song.id);
          });
          input.addEventListener("click", (event) => {
            event.stopPropagation();
            this.selectAudioTagRow(song.id);
          });
          input.addEventListener("input", () => {
            this.handleAudioTagFieldInput(song.id, fieldName, input.value, input);
          });
          cell.appendChild(input);
        });

        this.elements.audioTagTableBody.appendChild(row);
      }
    }

    renderAudioTagEditor() {
      if (this.elements.audioTagEditorLayout === null) {
        return;
      }
      this.currentView = "audio-tags";
      if (this.elements.pageTitle !== null) {
        this.elements.pageTitle.textContent = "Audio tag editor";
      }
      if (this.elements.audioTagFolderTree !== null) {
        this.elements.audioTagFolderTree.innerHTML = "";
        if (this.audioTagEditor.tree !== null) {
          this.renderAudioTagFolderNode(this.audioTagEditor.tree);
        } else if (this.audioTagEditor.loadingFolders) {
          this.elements.audioTagFolderTree.textContent = "Loading folders...";
        } else {
          this.elements.audioTagFolderTree.textContent = "No folders available.";
        }
      }
      this.renderAudioTagTable();
      this.updateAudioTagSaveButton();
    }

    async setAudioTagFolder(folderPath) {
      if (normalizeText(folderPath) === "") {
        return;
      }
      this.audioTagEditor.selectedFolderPath = folderPath;
      this.audioTagEditor.selectedSongId = null;
      if (!this.audioTagEditor.statusError) {
        this.audioTagEditor.statusMessage = "";
      }
      this.renderAudioTagEditor();
      await this.loadAudioTagSongs(folderPath);
      this.renderAudioTagEditor();
    }

    handleAudioTagFieldInput(songId, fieldName, value, inputElement) {
      const song = this.getAudioTagSongById(songId);
      if (song === null) {
        return;
      }

      const draft = this.getAudioTagSongDraft(songId) || {
        title: `${song.title ?? ""}`,
        artist: `${song.artist ?? ""}`,
        album: `${song.album ?? ""}`,
        year: `${song.year ?? ""}`,
        genre: `${song.genre ?? ""}`,
      };
      draft[fieldName] = value;

      if (this.isAudioTagDraftDirty(song, draft)) {
        this.audioTagEditor.drafts.set(songId, draft);
        this.audioTagEditor.dirtySongIds.add(songId);
      } else {
        this.audioTagEditor.drafts.delete(songId);
        this.audioTagEditor.dirtySongIds.delete(songId);
      }

      if (fieldName === "year" && inputElement instanceof HTMLElement) {
        inputElement.classList.toggle("is-invalid", !this.isAudioTagYearValid(value));
      }

      if (this.audioTagEditor.dirtySongIds.size > 0) {
        this.audioTagEditor.statusMessage = `${this.audioTagEditor.dirtySongIds.size} row${
          this.audioTagEditor.dirtySongIds.size === 1 ? "" : "s"
        } modified. Frontend preview only.`;
        this.audioTagEditor.statusError = false;
      } else {
        this.audioTagEditor.statusMessage = "";
        this.audioTagEditor.statusError = false;
      }

      this.updateAudioTagSaveButton();
    }

    selectAudioTagRow(songId) {
      if (this.getAudioTagSongById(songId) === null) {
        return;
      }
      if (this.audioTagEditor.selectedSongId === songId) {
        return;
      }
      this.audioTagEditor.selectedSongId = songId;
      this.updateAudioTagRowSelection();
      this.updateAudioTagSaveButton();
    }

    showAudioTagApplyModal() {
      if (
        this.elements.audioTagApplyModal === null ||
        this.elements.audioTagApplyModalCopy === null ||
        this.elements.confirmAudioTagApplyButton === null
      ) {
        return;
      }
      const selectedSong = this.getSelectedAudioTagSong();
      const songsInFolder = this.getAudioTagSongsForFolder(
        this.audioTagEditor.selectedFolderPath
      );
      if (selectedSong === null || songsInFolder.length < 2) {
        return;
      }
      this.audioTagApplyReturnFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.elements.audioTagApplyModalCopy.textContent =
        `Apply artist, album, year, and genre from "${selectedSong.file_name}" to the other songs in this folder? This prepares the edits, then you still need to save changes.`;
      this.elements.confirmAudioTagApplyButton.disabled = false;
      this.elements.audioTagApplyModal.hidden = false;
      document.body.classList.add("modal-open");
      this.elements.confirmAudioTagApplyButton.focus();
    }

    hideAudioTagApplyModal() {
      if (this.elements.audioTagApplyModal !== null) {
        this.elements.audioTagApplyModal.hidden = true;
      }
      if (this.elements.confirmAudioTagApplyButton !== null) {
        this.elements.confirmAudioTagApplyButton.disabled = false;
      }
      document.body.classList.remove("modal-open");
      if (this.audioTagApplyReturnFocus instanceof HTMLElement) {
        this.audioTagApplyReturnFocus.focus();
      }
      this.audioTagApplyReturnFocus = null;
    }

    confirmApplyAudioTags() {
      const sourceSong = this.getSelectedAudioTagSong();
      if (sourceSong === null) {
        this.hideAudioTagApplyModal();
        return;
      }
      const sourceValues = {
        artist: this.getAudioTagRowValue(sourceSong, "artist"),
        album: this.getAudioTagRowValue(sourceSong, "album"),
        year: this.getAudioTagRowValue(sourceSong, "year"),
        genre: this.getAudioTagRowValue(sourceSong, "genre"),
      };
      const songsInFolder = this.getAudioTagSongsForFolder(
        this.audioTagEditor.selectedFolderPath
      );
      let appliedCount = 0;

      for (const song of songsInFolder) {
        if (song.id === sourceSong.id) {
          continue;
        }
        const draft = this.getAudioTagSongDraft(song.id) || {
          title: `${song.title ?? ""}`,
          artist: `${song.artist ?? ""}`,
          album: `${song.album ?? ""}`,
          year: `${song.year ?? ""}`,
          genre: `${song.genre ?? ""}`,
        };
        draft.artist = sourceValues.artist;
        draft.album = sourceValues.album;
        draft.year = sourceValues.year;
        draft.genre = sourceValues.genre;

        if (this.isAudioTagDraftDirty(song, draft)) {
          this.audioTagEditor.drafts.set(song.id, draft);
          this.audioTagEditor.dirtySongIds.add(song.id);
        } else {
          this.audioTagEditor.drafts.delete(song.id);
          this.audioTagEditor.dirtySongIds.delete(song.id);
        }
        appliedCount += 1;
      }

      this.audioTagEditor.statusMessage = `${appliedCount} row${
        appliedCount === 1 ? "" : "s"
      } updated from the selected song. Save changes to persist them.`;
      this.audioTagEditor.statusError = false;
      this.hideAudioTagApplyModal();
      this.renderAudioTagEditor();
    }

    async saveAudioTagChanges() {
      if (this.audioTagEditor.dirtySongIds.size === 0) {
        return;
      }

      for (const songId of this.audioTagEditor.dirtySongIds) {
        const draft = this.getAudioTagSongDraft(songId);
        if (draft === null) {
          continue;
        }
        if (!this.isAudioTagYearValid(draft.year)) {
          this.audioTagEditor.statusMessage =
            "Year must be empty or contain digits only before saving.";
          this.audioTagEditor.statusError = true;
          this.updateAudioTagSaveButton();
          return;
        }
      }

      const payload = {
        songs: Array.from(this.audioTagEditor.dirtySongIds)
          .map((songId) => {
            const song = this.getAudioTagSongById(songId);
            const draft = this.getAudioTagSongDraft(songId);
            if (song === null || draft === null) {
              return null;
            }
            return {
              song_id: songId,
              title: normalizeText(draft.title) || null,
              artist: normalizeText(draft.artist) || null,
              album: normalizeText(draft.album) || null,
              year:
                normalizeText(draft.year) === ""
                  ? null
                  : Number.parseInt(normalizeText(draft.year), 10),
              genre: normalizeText(draft.genre) || null,
            };
          })
          .filter((song) => song !== null),
      };

      this.audioTagEditor.savingSongs = true;
      this.updateAudioTagSaveButton();

      try {
        const response = await fetch("/api/library/song-tags", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });
        const responsePayload = await response.json();
        if (!response.ok) {
          throw new Error(responsePayload.detail || `HTTP ${response.status}`);
        }

        const updatedSongs = Array.isArray(responsePayload.songs) ? responsePayload.songs : [];
        const updatedSongsById = new Map(updatedSongs.map((song) => [song.id, song]));
        this.audioTagEditor.songs = this.audioTagEditor.songs.map((song) =>
          updatedSongsById.get(song.id) || song
        );
        for (const songId of updatedSongsById.keys()) {
          this.audioTagEditor.drafts.delete(songId);
          this.audioTagEditor.dirtySongIds.delete(songId);
        }

        this.audioTagEditor.statusMessage =
          "Tags saved to audio files and synchronized with the library.";
        this.audioTagEditor.statusError = false;
      } catch (error) {
        this.audioTagEditor.statusMessage =
          error instanceof Error ? error.message : "Unable to save audio tags.";
        this.audioTagEditor.statusError = true;
      } finally {
        this.audioTagEditor.savingSongs = false;
      }
      this.renderAudioTagEditor();
    }

    renderSettings() {
      this.elements.title.value = this.blindtest.title;
      this.elements.prePlayDelay.value = this.blindtest.pre_play_delay_sec;
      this.elements.autoEnabledDefault.checked = this.blindtest.auto_enabled_default;
      this.elements.hintsEnabledDefault.checked = this.blindtest.hints_enabled_default;
      this.elements.answerTimerEnabled.checked = this.blindtest.answer_timer_enabled;
      this.elements.answerDuration.value = this.blindtest.answer_duration_sec;
      this.elements.round3StepDurations.value = this.blindtest.round3_step_durations;
      this.elements.round3StepGap.value = this.blindtest.round3_step_gap_sec;
      for (const input of this.elements.gameMode) {
        input.checked = input.value === this.blindtest.game_mode;
      }
      for (const input of this.elements.round3ProgressionMode) {
        input.checked = input.value === this.blindtest.round3_progression_mode;
      }
      this.updateRoundOrderButton();
      if (
        this.elements.roundOrderModal !== null &&
        this.elements.roundOrderModal.hidden === false
      ) {
        this.renderRoundOrderModal();
      }
    }

    updateRoundOrderButton() {
      const button = this.elements.showRoundOrderButton;
      if (button === null) {
        return;
      }

      const isBlindUp = this.blindtest.game_mode === "blindup";
      button.textContent = isBlindUp ? "shuffle round 2-3" : "list";
    }

    getOrderedSlotsForRound(roundNumber) {
      if (roundNumber === 1 || this.blindtest.game_mode !== "blindup") {
        return this.blindtest.songs.slice();
      }

      const slotMap = new Map(this.blindtest.songs.map((slot) => [slot.slot_id, slot]));
      const storedOrder =
        roundNumber === 2
          ? this.blindtest.round2_song_order
          : this.blindtest.round3_song_order;
      return this.mergeRoundOrder(storedOrder, this.blindtest.songs.map((slot) => slot.slot_id), false)
        .map((slotId) => slotMap.get(slotId) || null)
        .filter((slot) => slot !== null);
    }

    getRoundOrderLine(slot, index) {
      const source = this.getSlotSource(slot);
      const title =
        normalizeText(slot.override_title) ||
        normalizeText(source.title) ||
        "Missing song";
      const artist =
        normalizeText(slot.override_artist) ||
        normalizeText(source.artist) ||
        "";
      const flags = [];
      if (this.isSlotMissing(slot)) {
        flags.push("missing audio");
      } else if (this.isSlotPending(slot)) {
        flags.push("pending");
      }
      const details = artist ? `${title} - ${artist}` : title;
      return `${index + 1}. ${details}${flags.length > 0 ? ` [${flags.join(", ")}]` : ""}`;
    }

    getRoundOrderText(roundNumber) {
      const orderedSlots = this.getOrderedSlotsForRound(roundNumber);
      if (orderedSlots.length === 0) {
        return "No songs in this round.";
      }
      return orderedSlots.map((slot, index) => this.getRoundOrderLine(slot, index)).join("\n");
    }

    getRoundOrderModalText() {
      const sections = [`Round 1\n${this.getRoundOrderText(1)}`];
      if (this.blindtest.game_mode === "blindup") {
        sections.push(`Round 2\n${this.getRoundOrderText(2)}`);
        sections.push(`Round 3\n${this.getRoundOrderText(3)}`);
      }
      return sections.join("\n\n");
    }

    renderRoundOrderModal() {
      if (this.elements.roundOrderText !== null) {
        this.elements.roundOrderText.value = this.getRoundOrderModalText();
      }
      if (this.elements.shuffleRoundOrderButton !== null) {
        this.elements.shuffleRoundOrderButton.hidden = this.blindtest.game_mode !== "blindup";
      }
    }

    showRoundOrderModal() {
      if (this.elements.roundOrderModal === null) {
        return;
      }
      this.syncBlindupRoundOrders();
      this.roundOrderReturnFocus = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      this.renderRoundOrderModal();
      this.elements.roundOrderModal.hidden = false;
      document.body.classList.add("modal-open");
      if (this.blindtest.game_mode === "blindup" && this.elements.shuffleRoundOrderButton !== null) {
        this.elements.shuffleRoundOrderButton.focus();
      } else if (this.elements.closeRoundOrderFooterButton !== null) {
        this.elements.closeRoundOrderFooterButton.focus();
      }
    }

    hideRoundOrderModal() {
      if (this.elements.roundOrderModal !== null) {
        this.elements.roundOrderModal.hidden = true;
      }
      document.body.classList.remove("modal-open");
      if (this.roundOrderReturnFocus instanceof HTMLElement) {
        this.roundOrderReturnFocus.focus();
      }
      this.roundOrderReturnFocus = null;
    }

    renderSongList() {
      this.updatePageSongCount();
      this.elements.songList.innerHTML = "";
      for (const slot of this.blindtest.songs) {
        const source = this.getSlotSource(slot);
        const missing = this.isSlotMissing(slot);
        const pending = this.isSlotPending(slot);
        const selectionCheckState = this.getSlotSelectionCheckState(slot);
        const card = document.createElement("article");
        card.className = "song-card";
        card.draggable = true;
        card.dataset.slotId = String(slot.slot_id);
        if (missing) {
          card.classList.add("missing");
        }
        if (pending) {
          card.classList.add("pending");
        }
        if (selectionCheckState === "invalid") {
          card.classList.add("selection-invalid");
        } else if (selectionCheckState === "warning") {
          card.classList.add("selection-warning");
        } else if (selectionCheckState === "valid") {
          card.classList.add("selection-valid");
        }
        if (slot.slot_id === this.activeSlotId) {
          card.classList.add("active");
        }

        const cover = this.createCoverThumb(pending ? { title: "+" } : source);
        const body = document.createElement("div");
        const title =
          pending
            ? "New song slot"
            : normalizeText(slot.override_title) ||
              normalizeText(source.title) ||
              "Missing song";
        const artist =
          pending
            ? "Open the library to add songs."
            : normalizeText(slot.override_artist) || normalizeText(source.artist);
        const statusLine = missing
          ? '<div class="song-card-status">Missing audio</div>'
          : "";
        body.innerHTML = `
          <div class="song-card-header">
            <div class="song-card-meta">
              <div class="song-card-title">${this.escapeHtml(title)}</div>
              <div class="song-card-subtitle">${this.escapeHtml(artist || "Unknown artist")}</div>
              ${statusLine}
            </div>
          </div>
          <div class="song-card-times">${this.escapeHtml(
            formatCardDuration(slot.start_sec, slot.duration_sec)
          )}</div>
          <div class="song-card-actions">
            <button class="button-secondary button-compact" type="button" data-action="edit">Edit</button>
            <button class="button-danger button-compact" type="button" data-action="remove">Remove</button>
          </div>
        `;
        card.appendChild(cover);
        card.appendChild(body);
        card.addEventListener("click", (event) => {
          const action = event.target.closest("button");
          if (action !== null) {
            if (action.dataset.action === "edit") {
              this.setActiveSlot(slot.slot_id);
            }
            if (action.dataset.action === "remove") {
              this.showRemoveSongModal(slot.slot_id);
            }
            event.stopPropagation();
            return;
          }
          this.setActiveSlot(slot.slot_id);
        });
        card.addEventListener("dragstart", (event) => {
          card.classList.add("is-dragging");
          event.dataTransfer.setData("text/plain", String(slot.slot_id));
          event.dataTransfer.setData("application/x-blindup-slot", String(slot.slot_id));
          event.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragend", () => {
          card.classList.remove("is-dragging");
          card.classList.remove("drag-over");
        });
        card.addEventListener("dragover", (event) => {
          event.preventDefault();
          card.classList.add("drag-over");
          event.dataTransfer.dropEffect = "move";
        });
        card.addEventListener("dragleave", () => {
          card.classList.remove("drag-over");
        });
        card.addEventListener("drop", (event) => {
          event.preventDefault();
          card.classList.remove("drag-over");
          const librarySongId = event.dataTransfer.getData("application/x-blindup-library-song");
          if (librarySongId) {
            this.replaceSlotSong(slot.slot_id, Number(librarySongId));
            return;
          }
          const draggedSlotId = Number(event.dataTransfer.getData("application/x-blindup-slot"));
          if (draggedSlotId && draggedSlotId !== slot.slot_id) {
            const rect = card.getBoundingClientRect();
            const placeAfter = event.clientY > rect.top + rect.height / 2;
            this.moveSlot(draggedSlotId, slot.slot_id, placeAfter);
          }
        });
        this.elements.songList.appendChild(card);
      }
    }

    renderLibrary() {
      const query = this.elements.librarySearch.value.trim().toLowerCase();
      this.elements.libraryList.innerHTML = "";
      const songs = this.librarySongs.filter((song) => {
        if (!query) {
          return true;
        }
        return [song.title, song.artist, song.album, song.year]
          .join(" ")
          .toLowerCase()
          .includes(query);
      });

      for (const song of songs) {
        const item = document.createElement("article");
        item.className = "library-item";
        item.draggable = true;
        item.dataset.songId = String(song.id);
        const cover = this.createCoverThumb(song);
        const body = document.createElement("div");
        const details = [normalizeText(song.album), song.year === null || song.year === undefined ? "" : String(song.year)]
          .filter(Boolean)
          .join(" • ");
        body.innerHTML = `
          <div class="library-item-header">
            <div class="library-item-meta">
              <div class="library-item-title">${this.escapeHtml(
                normalizeText(song.title) || `Song ${song.id}`
              )} - ${this.escapeHtml(normalizeText(song.artist) || "Unknown artist")}</div>
              <div class="library-item-subtitle">${this.escapeHtml(details || " ")}</div>
              <div class="library-item-details">${this.escapeHtml(
                formatDuration(song.duration_sec)
              )}</div>
            </div>
          </div>
        `;
        item.appendChild(cover);
        item.appendChild(body);
        item.addEventListener("click", () => {
          if (this.activeSlotId === null) {
            this.appendSlot(song.id);
            return;
          }
          this.replaceSlotSong(this.activeSlotId, song.id);
        });
        item.addEventListener("dragstart", (event) => {
          item.classList.add("is-dragging");
          event.dataTransfer.setData("text/plain", String(song.id));
          event.dataTransfer.setData("application/x-blindup-library-song", String(song.id));
          event.dataTransfer.effectAllowed = "copyMove";
        });
        item.addEventListener("dragend", () => {
          item.classList.remove("is-dragging");
        });
        this.elements.libraryList.appendChild(item);
      }
    }

    updatePageSongCount() {
      if (
        this.elements.pageSongCount === null ||
        this.elements.pageSongCountValue === null
      ) {
        return;
      }

      const isEditorView = this.currentView === "editor";
      this.elements.pageSongCount.hidden = !isEditorView;
      if (!isEditorView) {
        return;
      }

      this.elements.pageSongCountValue.textContent = String(this.blindtest.songs.length);
    }

    renderBackgroundGallery() {
      if (this.elements.backgroundGallery === null) {
        return;
      }

      const slot = this.getActiveSlot();
      const canAssignBackground = slot !== null && !this.isSlotPending(slot);
      const currentBackground = canAssignBackground
        ? normalizeText(slot.override_background)
        : "";
      this.elements.backgroundGallery.innerHTML = "";

      if (this.backgroundGallery.length === 0) {
        const empty = document.createElement("div");
        empty.className = "background-gallery-empty";
        empty.textContent = "No backgrounds available.";
        this.elements.backgroundGallery.appendChild(empty);
        return;
      }

      for (const background of this.backgroundGallery) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "library-item cover-choice";
        if (normalizeText(background.url) === currentBackground) {
          button.classList.add("is-active");
        }
        button.disabled = !canAssignBackground;
        const thumb = this.createImageThumb(
          background.url,
          background.name || "Background"
        );
        const body = document.createElement("div");
        body.innerHTML = `
          <div class="library-item-header">
            <div class="library-item-meta">
              <div class="library-item-title">${this.escapeHtml(background.name || "Background")}</div>
              <div class="library-item-subtitle">Preset background</div>
              <div class="library-item-details">Click to use this image</div>
            </div>
          </div>
        `;
        button.appendChild(thumb);
        button.appendChild(body);
        button.addEventListener("click", () =>
          this.applyBackgroundSelection(background.url)
        );
        this.elements.backgroundGallery.appendChild(button);
      }
    }

    renderEditor() {
      const slot = this.getActiveSlot();
      this.updateEditorNavigationButtons();
      this.renderBackgroundGallery();
      if (slot === null) {
        this.showEditorEmpty();
        return;
      }
      if (this.isSlotPending(slot)) {
        this.showEditorEmpty("Open the library to add songs.", false);
        return;
      }

      this.elements.songEditorContent.hidden = false;
      this.fillMetadataForm(slot);
      this.renderCoverDisplay(slot);
      this.loadSlotWaveform(slot).catch(() => {
        this.showAudioError();
      });
    }

    fillMetadataForm(slot) {
      const source = this.getSlotSource(slot);
      this.elements.overrideTitle.value = slot.override_title || "";
      this.elements.overrideArtist.value = slot.override_artist || "";
      this.elements.overrideAlbum.value = slot.override_album || "";
      this.elements.overrideYear.value = slot.override_year === "" ? "" : slot.override_year;
      this.elements.overrideGenre.value = slot.override_genre || "";
      this.elements.overrideBackground.value = slot.override_background || "";
      this.elements.customHint.value = slot.custom_hint || "";
      this.elements.overrideTitle.placeholder = normalizeText(source.title);
      this.elements.overrideArtist.placeholder = normalizeText(source.artist);
      this.elements.overrideAlbum.placeholder = normalizeText(source.album);
      this.elements.overrideYear.placeholder =
        source.year === null || source.year === undefined ? "" : String(source.year);
      this.elements.overrideGenre.placeholder = normalizeText(source.genre);
      this.elements.overrideBackground.placeholder = "";
      this.updateClearBackgroundButtonState();
      this.updateBackgroundPreviewButtonState();
    }

    renderCoverDisplay(slot) {
      if (slot === null) {
        this.showCoverDisplayStatus("No target song selected.");
        return;
      }
      if (this.isSlotPending(slot)) {
        this.showCoverDisplayStatus("Open the library to add a song.");
        return;
      }
      if (this.isSlotMissing(slot) || slot.song_id === null) {
        this.showCoverDisplayStatus("Cover unavailable.");
        return;
      }

      const existingCover = this.getSlotCoverPath(slot);
      if (existingCover) {
        this.showCoverDisplayImage(existingCover, slot);
        return;
      }

      this.showCoverDisplayStatus("No extracted cover.");
    }

    showCoverDisplayStatus(message) {
      if (this.elements.coverDisplayStatus !== null) {
        this.elements.coverDisplayStatus.hidden = false;
        this.elements.coverDisplayStatus.textContent = message;
      }
      if (this.elements.coverDisplayImage !== null) {
        this.elements.coverDisplayImage.hidden = true;
        this.elements.coverDisplayImage.removeAttribute("src");
      }
    }

    showCoverDisplayImage(imageUrl, slot) {
      if (this.elements.coverDisplayStatus !== null) {
        this.elements.coverDisplayStatus.hidden = true;
      }
      if (this.elements.coverDisplayImage !== null) {
        this.elements.coverDisplayImage.hidden = false;
        this.elements.coverDisplayImage.src = imageUrl;
        const source = this.getSlotSource(slot);
        const title =
          normalizeText(slot.override_title) ||
          normalizeText(source.title) ||
          "target song";
        this.elements.coverDisplayImage.alt = `Cover for ${title}`;
      }
    }

    async loadSlotWaveform(slot) {
      if (this.isSlotMissing(slot)) {
        this.currentLoadedSongId = null;
        this.destroyWaveform();
        this.pendingStart = slot.start_sec;
        this.selectionEnd =
          Number.isFinite(slot.start_sec) && Number.isFinite(slot.duration_sec)
            ? slot.start_sec + slot.duration_sec
            : null;
        this.updateDisplays();
        this.updateMarkLabel();
        this.showAudioError();
        return;
      }

      if (slot.song_id === this.currentLoadedSongId && this.wavesurfer !== null) {
        this.pendingStart = slot.start_sec;
        this.selectionEnd =
          Number.isFinite(slot.start_sec) && Number.isFinite(slot.duration_sec)
            ? slot.start_sec + slot.duration_sec
            : null;
        this.renderCurrentSelection();
        this.updateDisplays();
        this.updateMarkLabel();
        return;
      }

      this.currentLoadedSongId = slot.song_id;
      const requestedSongId = slot.song_id;
      this.destroyWaveform();
      this.pendingStart = slot.start_sec;
      this.selectionEnd =
        Number.isFinite(slot.start_sec) && Number.isFinite(slot.duration_sec)
          ? slot.start_sec + slot.duration_sec
          : null;
      this.currentZoom = DEFAULT_ZOOM;
      this.hideError();
      this.updateDisplays();
      this.clearWaveformPlaceholder();
      this.setWaveformControlsDisabled(true);

      await this.ensureWaveLibraries();
      if (this.currentLoadedSongId !== requestedSongId) {
        return;
      }

      this.initializeWaveform(`/api/audio/${slot.song_id}`);
      this.regions.on("region-updated", (region) => this.syncSelectionFromRegion(region));
      this.regions.on("region-update-end", (region) => this.syncSelectionFromRegion(region));
      this.wavesurfer.on("timeupdate", () => {
        this.updateDisplays();
        this.updateMarkLabel();
      });
      this.wavesurfer.on("interaction", () => {
        this.handleWaveInteraction();
      });
      this.wavesurfer.on("ready", () => {
        this.hideError();
        this.resetZoom();
        this.setWaveformControlsDisabled(false);
        this.renderCurrentSelection();
        this.updateDisplays();
        this.updateMarkLabel();
      });
      this.wavesurfer.on("error", () => this.showAudioError());
    }

    initializeWaveform(audioUrl) {
      try {
        this.createWaveformInstance(audioUrl);
      } catch (error) {
        this.waveSurferLib = WaveSurferFallback;
        this.regionsLib = RegionsFallback;
        this.createWaveformInstance(audioUrl);
      }
    }

    createWaveformInstance(audioUrl) {
      this.regions = this.regionsLib.create();
      this.wavesurfer = this.waveSurferLib.create({
        container: "#waveform",
        height: 120,
        mediaControls: true,
        url: audioUrl,
        plugins: [this.regions],
      });
    }

    createImageThumb(imageUrl, label = "Background") {
      const thumb = document.createElement("div");
      thumb.className = "cover-thumb cover-thumb-image";
      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = label;
      thumb.appendChild(image);
      return thumb;
    }

    destroyWaveform() {
      if (this.wavesurfer !== null) {
        this.wavesurfer.destroy();
      }
      this.wavesurfer = null;
      this.regions = null;
    }

    showEditorEmpty(message = "", clearSelection = true) {
      if (clearSelection) {
        this.activeSlotId = null;
      }
      this.currentLoadedSongId = null;
      this.elements.songEditorContent.hidden = true;
      this.destroyWaveform();
      this.pendingStart = null;
      this.selectionEnd = null;
      this.updateDisplays();
      this.updateMarkLabel();
      this.showPlaceholder(message);
      this.hideError();
      this.setWaveformControlsDisabled(true);
      this.showCoverDisplayStatus(message ? "Cover unavailable." : "No target song selected.");
      this.updateClearBackgroundButtonState();
      this.updateBackgroundPreviewButtonState();
    }

    showPlaceholder(message) {
      if (!message) {
        this.clearWaveformPlaceholder();
        return;
      }
      this.elements.waveform.innerHTML = `<div class="waveform-empty">${this.escapeHtml(
        message
      )}</div>`;
    }

    clearWaveformPlaceholder() {
      this.elements.waveform.innerHTML = "";
    }

    showAudioError() {
      this.elements.error.hidden = false;
      this.showPlaceholder("Audio unavailable");
      this.setWaveformControlsDisabled(true);
    }

    hideError() {
      this.elements.error.hidden = true;
    }

    setWaveformControlsDisabled(disabled) {
      this.elements.playPause.disabled = disabled;
      this.elements.zoomOut.disabled = disabled;
      this.elements.zoomIn.disabled = disabled;
      this.elements.zoomReset.disabled = disabled;
      this.elements.mark.disabled = disabled;
      this.elements.selectAll.disabled = disabled;
      this.elements.reset.disabled = disabled;
    }

    setZoom(value) {
      const minimumZoom = this.getFitZoom();
      this.currentZoom = clamp(value, minimumZoom, MAX_ZOOM);
      if (this.wavesurfer !== null) {
        this.wavesurfer.zoom(this.currentZoom);
      }
    }

    getFitZoom() {
      if (this.wavesurfer === null) {
        return MIN_ZOOM;
      }

      const duration = this.wavesurfer.getDuration();
      const containerWidth =
        (this.elements.waveWrap && this.elements.waveWrap.clientWidth) ||
        (this.elements.waveform && this.elements.waveform.clientWidth) ||
        0;
      if (!duration || !containerWidth) {
        return DEFAULT_ZOOM;
      }

      return Math.max(MIN_ZOOM, containerWidth / duration);
    }

    resetZoom() {
      this.setZoom(this.getFitZoom());
    }

    getActiveSlot() {
      return this.blindtest.songs.find((slot) => slot.slot_id === this.activeSlotId) || null;
    }

    getActiveSlotIndex() {
      return this.blindtest.songs.findIndex((slot) => slot.slot_id === this.activeSlotId);
    }

    isTypingTarget(target) {
      if (!(target instanceof HTMLElement)) {
        return false;
      }
      const tagName = target.tagName;
      return (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target.isContentEditable
      );
    }

    updateEditorNavigationButtons() {
      const activeIndex = this.getActiveSlotIndex();
      const hasPrevious = activeIndex > 0;
      const hasNext =
        activeIndex !== -1 && activeIndex < this.blindtest.songs.length - 1;
      if (this.elements.editorPrevSongButton !== null) {
        this.elements.editorPrevSongButton.disabled = !hasPrevious;
      }
      if (this.elements.editorNextSongButton !== null) {
        this.elements.editorNextSongButton.disabled = !hasNext;
      }
    }

    selectAdjacentSlot(direction) {
      const activeIndex = this.getActiveSlotIndex();
      if (activeIndex === -1) {
        return;
      }
      const nextIndex = activeIndex + direction;
      if (nextIndex < 0 || nextIndex >= this.blindtest.songs.length) {
        return;
      }
      this.setActiveSlot(this.blindtest.songs[nextIndex].slot_id);
      this.scrollSongListToActiveSlot();
    }

    scrollSongListToActiveSlot() {
      if (this.elements.songList === null || this.activeSlotId === null) {
        return;
      }
      const activeCard = this.elements.songList.querySelector(
        `[data-slot-id="${this.activeSlotId}"]`
      );
      if (!(activeCard instanceof HTMLElement)) {
        return;
      }

      const topOffset = activeCard.offsetTop - this.elements.songList.offsetTop;
      this.elements.songList.scrollTo({
        top: Math.max(0, topOffset),
        behavior: "smooth",
      });
    }

    handleEditorKeydown(event) {
      if (this.currentView !== "editor") {
        return;
      }
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (this.isTypingTarget(event.target)) {
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        this.selectAdjacentSlot(-1);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        this.selectAdjacentSlot(1);
      }
    }

    setActiveSlot(slotId) {
      this.activeSlotId = slotId;
      this.renderSongList();
      this.renderEditor();
    }

    appendPendingSlot() {
      const activeIndex = this.getActiveSlotIndex();
      const insertIndex = activeIndex === -1 ? this.blindtest.songs.length : activeIndex + 1;
      const slot = this.createSlot(null, insertIndex);
      this.blindtest.songs.splice(insertIndex, 0, slot);
      this.reindexSongs();
      this.setActiveSlot(slot.slot_id);
      this.setSidebarPanel("library");
      if (this.elements.librarySearch !== null) {
        this.elements.librarySearch.focus();
      }
    }

    appendSlot(songId) {
      const slot = this.createSlot(songId, this.blindtest.songs.length);
      this.blindtest.songs.push(slot);
      this.reindexSongs();
      this.setActiveSlot(slot.slot_id);
    }

    createSlot(songId, orderIndex) {
      return {
        slot_id: this.nextSlotId++,
        song_id: songId,
        order_index: orderIndex,
        slot_status: songId === null ? "pending" : "ok",
        start_sec: null,
        duration_sec: null,
        ...this.snapshotFromLibrarySong(songId),
        override_title: "",
        override_artist: "",
        override_album: "",
        override_year: "",
        override_genre: "",
        override_background: "",
        custom_hint: "",
      };
    }

    replaceSlotSong(slotId, songId) {
      const index = this.blindtest.songs.findIndex((slot) => slot.slot_id === slotId);
      if (index === -1) {
        return;
      }
      this.blindtest.songs[index] = {
        ...this.createSlot(songId, this.blindtest.songs[index].order_index),
        slot_id: slotId,
      };
      this.setActiveSlot(slotId);
      this.renderSongList();
      this.renderLibrary();
    }

    removeSlot(slotId) {
      const index = this.blindtest.songs.findIndex((slot) => slot.slot_id === slotId);
      if (index === -1) {
        return;
      }
      this.blindtest.songs.splice(index, 1);
      this.reindexSongs();
      if (this.activeSlotId === slotId) {
        const nextSlot = this.blindtest.songs[index] || this.blindtest.songs[index - 1] || null;
        this.activeSlotId = nextSlot ? nextSlot.slot_id : null;
      }
      this.renderSongList();
      this.renderEditor();
    }

    showRemoveSongModal(slotId) {
      const slot = this.blindtest.songs.find((item) => item.slot_id === slotId) || null;
      if (
        slot === null ||
        this.elements.removeSongModal === null ||
        this.elements.removeSongModalCopy === null
      ) {
        return;
      }

      const source = this.getSlotSource(slot);
      const title =
        this.isSlotPending(slot)
          ? "this pending slot"
          : normalizeText(slot.override_title) ||
            normalizeText(source.title) ||
            "this song";
      const artist =
        normalizeText(slot.override_artist) ||
        normalizeText(source.artist) ||
        "";
      this.pendingRemoveSlotId = slotId;
      this.elements.removeSongModalCopy.textContent = artist
        ? `Remove "${title}" by ${artist} from the song list?`
        : `Remove "${title}" from the song list?`;
      this.elements.removeSongModal.hidden = false;
      document.body.classList.add("modal-open");
      this.elements.confirmRemoveSongButton.focus();
    }

    hideRemoveSongModal() {
      this.pendingRemoveSlotId = null;
      if (this.elements.removeSongModal !== null) {
        this.elements.removeSongModal.hidden = true;
      }
      document.body.classList.remove("modal-open");
    }

    confirmRemoveSlot() {
      if (this.pendingRemoveSlotId === null) {
        return;
      }
      const slotId = this.pendingRemoveSlotId;
      this.hideRemoveSongModal();
      this.removeSlot(slotId);
    }

    getCurrentBackgroundPreviewPath() {
      return normalizeText(this.elements.overrideBackground.value);
    }

    updateBackgroundPreviewButtonState() {
      if (this.elements.previewBackgroundButton === null) {
        return;
      }
      this.elements.previewBackgroundButton.disabled = !this.getCurrentBackgroundPreviewPath();
    }

    updateClearBackgroundButtonState() {
      if (this.elements.clearBackgroundButton === null) {
        return;
      }
      const slot = this.getActiveSlot();
      this.elements.clearBackgroundButton.disabled =
        slot === null ||
        this.isSlotPending(slot) ||
        !normalizeText(this.elements.overrideBackground.value);
    }

    showBackgroundPreviewModal() {
      const imagePath = this.getCurrentBackgroundPreviewPath();
      if (
        !imagePath ||
        this.elements.backgroundPreviewModal === null ||
        this.elements.backgroundPreviewImage === null
      ) {
        return;
      }
      this.elements.backgroundPreviewImage.src = imagePath;
      this.elements.backgroundPreviewImage.alt = "Background preview";
      this.elements.backgroundPreviewModal.hidden = false;
      document.body.classList.add("modal-open");
      if (this.elements.closeBackgroundPreviewModalButton !== null) {
        this.elements.closeBackgroundPreviewModalButton.focus();
      }
    }

    hideBackgroundPreviewModal() {
      if (this.elements.backgroundPreviewModal !== null) {
        this.elements.backgroundPreviewModal.hidden = true;
      }
      if (this.elements.backgroundPreviewImage !== null) {
        this.elements.backgroundPreviewImage.removeAttribute("src");
      }
      document.body.classList.remove("modal-open");
    }

    showApplyBackgroundModal() {
      const imagePath = this.getCurrentBackgroundPreviewPath();
      if (
        !imagePath ||
        this.elements.applyBackgroundModal === null ||
        this.elements.applyBackgroundModalCopy === null
      ) {
        return;
      }

      const affectedSongs = this.blindtest.songs.filter((slot) => !this.isSlotPending(slot)).length;
      this.hideBackgroundPreviewModal();
      this.applyBackgroundReturnFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.elements.applyBackgroundModalCopy.textContent =
        affectedSongs > 0
          ? `Apply this background to ${affectedSongs} song${affectedSongs > 1 ? "s" : ""}?`
          : "No songs can receive this background yet.";
      if (this.elements.confirmApplyBackgroundButton !== null) {
        this.elements.confirmApplyBackgroundButton.disabled = affectedSongs === 0;
      }
      this.elements.applyBackgroundModal.hidden = false;
      document.body.classList.add("modal-open");
      if (this.elements.confirmApplyBackgroundButton !== null) {
        this.elements.confirmApplyBackgroundButton.focus();
      }
    }

    hideApplyBackgroundModal() {
      if (this.elements.applyBackgroundModal !== null) {
        this.elements.applyBackgroundModal.hidden = true;
      }
      if (this.elements.confirmApplyBackgroundButton !== null) {
        this.elements.confirmApplyBackgroundButton.disabled = false;
      }
      document.body.classList.remove("modal-open");
      if (this.applyBackgroundReturnFocus instanceof HTMLElement) {
        this.applyBackgroundReturnFocus.focus();
      }
      this.applyBackgroundReturnFocus = null;
    }

    confirmApplyBackgroundToAll() {
      const imagePath = this.getCurrentBackgroundPreviewPath();
      if (!imagePath) {
        this.hideApplyBackgroundModal();
        return;
      }

      for (const slot of this.blindtest.songs) {
        if (this.isSlotPending(slot)) {
          continue;
        }
        slot.override_background = imagePath;
      }

      const activeSlot = this.getActiveSlot();
      if (activeSlot !== null && !this.isSlotPending(activeSlot)) {
        this.elements.overrideBackground.value = activeSlot.override_background || "";
      }
      this.hideApplyBackgroundModal();
      this.renderSongList();
      this.renderBackgroundGallery();
      this.updateClearBackgroundButtonState();
      this.updateBackgroundPreviewButtonState();
    }

    moveSlot(draggedSlotId, targetSlotId, placeAfter) {
      const sourceIndex = this.blindtest.songs.findIndex((slot) => slot.slot_id === draggedSlotId);
      const targetIndex = this.blindtest.songs.findIndex((slot) => slot.slot_id === targetSlotId);
      if (sourceIndex === -1 || targetIndex === -1) {
        return;
      }
      const [slot] = this.blindtest.songs.splice(sourceIndex, 1);
      let insertIndex = targetIndex;
      if (sourceIndex < targetIndex) {
        insertIndex -= 1;
      }
      if (placeAfter) {
        insertIndex += 1;
      }
      this.blindtest.songs.splice(insertIndex, 0, slot);
      this.reindexSongs();
      this.renderSongList();
    }

    reindexSongs() {
      this.blindtest.songs.forEach((slot, index) => {
        slot.order_index = index;
      });
      this.syncBlindupRoundOrders();
      if (
        this.elements.roundOrderModal !== null &&
        this.elements.roundOrderModal.hidden === false
      ) {
        this.renderRoundOrderModal();
      }
    }

    handleMetadataInput(event) {
      const slot = this.getActiveSlot();
      if (slot === null) {
        return;
      }

      const field = event.target.name;
      if (!field) {
        return;
      }

      if (field === "override_year") {
        slot.override_year = event.target.value === "" ? "" : numberOrNull(event.target.value) ?? "";
      } else {
        slot[field] = event.target.value;
      }
      this.renderSongList();
      if (field === "override_background") {
        this.renderBackgroundGallery();
        this.updateBackgroundPreviewButtonState();
      }
    }

    applyBackgroundSelection(backgroundUrl) {
      const slot = this.getActiveSlot();
      if (slot === null || this.isSlotPending(slot)) {
        return;
      }

      slot.override_background = normalizeText(backgroundUrl);
      this.elements.overrideBackground.value = slot.override_background;
      this.renderSongList();
      this.renderBackgroundGallery();
      this.updateClearBackgroundButtonState();
      this.updateBackgroundPreviewButtonState();
    }

    clearBackgroundSelection() {
      const slot = this.getActiveSlot();
      if (slot === null || this.isSlotPending(slot)) {
        return;
      }

      slot.override_background = "";
      this.elements.overrideBackground.value = "";
      this.renderSongList();
      this.renderBackgroundGallery();
      this.updateClearBackgroundButtonState();
      this.updateBackgroundPreviewButtonState();
    }

    handleMark() {
      if (this.wavesurfer === null) {
        return;
      }

      const duration = this.wavesurfer.getDuration();
      const current = clamp(this.wavesurfer.getCurrentTime(), 0, duration || 0);
      this.applyMarkAtTime(current);
    }

    handleSelectAll() {
      if (this.wavesurfer === null) {
        return;
      }

      const duration = this.wavesurfer.getDuration();
      if (!(duration > 0)) {
        return;
      }

      this.pendingStart = 0;
      this.selectionEnd = duration;
      this.renderSelectionRegion();
      this.renderSongList();
    }

    handleWaveInteraction() {
      if (this.wavesurfer === null) {
        return;
      }

      const duration = this.wavesurfer.getDuration();
      const current = clamp(this.wavesurfer.getCurrentTime(), 0, duration || 0);
      this.applyMarkAtTime(current);
    }

    applyMarkAtTime(timeSec) {
      if (this.pendingStart === null) {
        this.pendingStart = timeSec;
        this.selectionEnd = null;
        this.renderPendingRegion();
        return;
      }

      if (this.selectionEnd === null) {
        if (timeSec < this.pendingStart) {
          this.pendingStart = timeSec;
          this.renderPendingRegion();
          return;
        }

        this.selectionEnd = timeSec;
        if (this.selectionEnd <= this.pendingStart) {
          this.selectionEnd = this.pendingStart + MIN_REGION_SPAN;
        }
        this.renderSelectionRegion();
        return;
      }

      const boundary = this.pickBoundaryToMove(timeSec);
      if (boundary === "start") {
        this.pendingStart = timeSec;
      } else {
        this.selectionEnd = timeSec;
      }

      this.correctSelection();
      this.renderSelectionRegion();
    }

    pickBoundaryToMove(timeSec) {
      if (
        this.pendingStart === null ||
        this.selectionEnd === null ||
        this.selectionEnd <= this.pendingStart
      ) {
        return "end";
      }

      if (timeSec <= this.pendingStart) {
        return "start";
      }
      if (timeSec >= this.selectionEnd) {
        return "end";
      }

      const relative = (timeSec - this.pendingStart) / (this.selectionEnd - this.pendingStart);
      return relative <= 1 / 4 ? "start" : "end";
    }

    correctSelection() {
      if (this.wavesurfer === null || this.pendingStart === null || this.selectionEnd === null) {
        return;
      }

      const duration = this.wavesurfer.getDuration();
      this.pendingStart = Math.max(0, this.pendingStart);
      this.selectionEnd = Math.max(this.pendingStart + MIN_REGION_SPAN, this.selectionEnd);
      if (duration > 0 && this.selectionEnd > duration) {
        this.selectionEnd = duration;
        this.pendingStart = Math.max(0, this.selectionEnd - MIN_REGION_SPAN);
      }
    }

    renderPendingRegion() {
      if (this.wavesurfer === null || this.regions === null || this.pendingStart === null) {
        return;
      }

      const duration = this.wavesurfer.getDuration();
      const end =
        duration > 0
          ? Math.min(duration, this.pendingStart + MIN_REGION_SPAN)
          : this.pendingStart + MIN_REGION_SPAN;
      this.regions.clearRegions();
      this.regions.addRegion({
        start: this.pendingStart,
        end,
        drag: true,
        resize: false,
        pending: true,
      });
      this.persistSelection();
      this.updateDisplays();
      this.updateMarkLabel();
      this.renderSongList();
    }

    renderSelectionRegion() {
      if (
        this.wavesurfer === null ||
        this.regions === null ||
        this.pendingStart === null ||
        this.selectionEnd === null
      ) {
        return;
      }

      this.correctSelection();
      this.regions.clearRegions();
      this.regions.addRegion({
        start: this.pendingStart,
        end: this.selectionEnd,
        drag: true,
        resize: true,
        pending: false,
      });
      this.persistSelection();
      this.updateDisplays();
      this.updateMarkLabel();
      this.renderSongList();
    }

    renderCurrentSelection() {
      if (this.regions === null) {
        return;
      }

      this.regions.clearRegions();
      if (this.pendingStart === null) {
        this.persistSelection();
        this.updateDisplays();
        this.updateMarkLabel();
        return;
      }
      if (this.selectionEnd === null) {
        this.renderPendingRegion();
        return;
      }
      this.renderSelectionRegion();
    }

    syncSelectionFromRegion(region) {
      this.pendingStart = region.start;
      this.selectionEnd = region.pending ? null : region.end;
      this.persistSelection();
      this.updateDisplays();
      this.updateMarkLabel();
      this.renderSongList();
    }

    resetSelection() {
      this.pendingStart = null;
      this.selectionEnd = null;
      if (this.regions !== null) {
        this.regions.clearRegions();
      }
      this.persistSelection();
      this.updateDisplays();
      this.updateMarkLabel();
      this.renderSongList();
    }

    persistSelection() {
      const slot = this.getActiveSlot();
      if (slot === null) {
        return;
      }

      slot.start_sec = this.pendingStart;
      slot.duration_sec =
        Number.isFinite(this.pendingStart) && Number.isFinite(this.selectionEnd)
          ? Math.max(0, this.selectionEnd - this.pendingStart)
          : null;
    }

    updateDisplays() {
      const current = this.wavesurfer ? this.wavesurfer.getCurrentTime() : 0;
      this.elements.currentTime.textContent = formatTime(current);
      this.elements.startTime.textContent = formatTime(this.pendingStart);
      this.elements.endTime.textContent = formatTime(this.selectionEnd);
      this.elements.duration.textContent =
        Number.isFinite(this.pendingStart) && Number.isFinite(this.selectionEnd)
          ? formatDuration(this.selectionEnd - this.pendingStart)
          : "--.-s";
    }

    updateMarkLabel() {
      this.elements.mark.textContent = "Mark";
    }

    formatScanStatus(status, mode) {
      const label = mode === "update" ? "Scan + update" : "Scan";
      if (status === "running") {
        return `${label} running`;
      }
      if (status === "stopping") {
        return `${label} stopping`;
      }
      if (status === "error") {
        return `${label} error`;
      }
      return "Idle";
    }

    formatUpdatedAt(value) {
      const normalized = normalizeText(value);
      if (!normalized) {
        return "Updated date unavailable";
      }
      const parsed = new Date(normalized);
      if (Number.isNaN(parsed.getTime())) {
        return normalized;
      }
      return `Updated ${parsed.toLocaleString()}`;
    }

    getEditorPath() {
      if (Number.isFinite(this.blindtest.id)) {
        return `/editor/${this.blindtest.id}`;
      }
      return "/editor/new";
    }

    clearPendingPlayerDraft() {
      window.sessionStorage.removeItem(PLAYER_DRAFT_STORAGE_KEY);
      window.sessionStorage.removeItem(PLAYER_RETURN_URL_STORAGE_KEY);
      window.sessionStorage.removeItem(RESTORE_EDITOR_DRAFT_STORAGE_KEY);
    }

    consumeEditorDraftRestore() {
      const shouldRestore =
        window.sessionStorage.getItem(RESTORE_EDITOR_DRAFT_STORAGE_KEY) === "1";
      const returnUrl = window.sessionStorage.getItem(PLAYER_RETURN_URL_STORAGE_KEY);
      const draft = readSessionJson(PLAYER_DRAFT_STORAGE_KEY);
      if (!shouldRestore || !returnUrl || returnUrl !== window.location.pathname || draft === null) {
        return null;
      }

      window.sessionStorage.removeItem(RESTORE_EDITOR_DRAFT_STORAGE_KEY);
      return draft;
    }

    renderPlayerDraftMissing() {
      this.currentView = "player";
      this.playerElements.panelLabel.textContent = "Unavailable";
      this.playerElements.mainTitle.textContent = "BLINDUP";
      this.playerElements.subtitle.textContent = "Open the player from the editor.";
      this.playerElements.position.textContent = "";
      this.playerElements.hints.hidden = true;
      this.clearPlayerAnswer();
      this.playerElements.countdown.hidden = true;
      this.playerElements.error.hidden = true;
      this.playerElements.stepButton.hidden = true;
    }

    async refreshBlindtests() {
      const response = await fetch("/api/blindtests");
      const payload = await response.json();
      this.homeBlindtests = payload.blindtests || [];
      this.renderHome();
    }

    async refreshSongs() {
      await this.loadSongs();
      if (this.elements.libraryList !== null) {
        this.renderLibrary();
      }
    }

    async handleScanAction(mode) {
      const status = this.scanState.status;
      if (status === "running" || status === "stopping") {
        await fetch("/api/library/scan/stop", {
          method: "POST",
        });
        await this.refreshScanStatus();
        this.startScanPolling();
        return;
      }

      await fetch("/api/library/scan/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mode }),
      });
      await this.refreshScanStatus();
      this.startScanPolling();
    }

    async refreshScanStatus() {
      const response = await fetch("/api/library/scan/status");
      const payload = await response.json();
      this.scanState = {
        status: payload.status || "idle",
        mode: payload.mode || null,
        summary: payload.summary || null,
        error: payload.error || null,
      };
      const summaryKey = JSON.stringify(this.scanState.summary || {});
      if (
        this.scanState.status === "idle" &&
        this.scanState.summary !== null &&
        summaryKey !== this.latestScanSummaryKey
      ) {
        this.latestScanSummaryKey = summaryKey;
        await this.refreshSongs();
      }
      this.renderScan();
    }

    async handleSongListExport() {
      this.scanSongListState = {
        message: "",
        error: false,
        busy: true,
      };
      this.renderScan();

      try {
        const response = await fetch("/api/library/song-list", {
          method: "POST",
        });
        let payload = {};
        try {
          payload = await response.json();
        } catch (error) {
          payload = {};
        }
        if (!response.ok) {
          throw new Error(normalizeText(payload.detail) || `HTTP ${response.status}`);
        }
        this.scanSongListState = {
          message: `Created ${
            normalizeText(payload.path) || "song_list.tsv"
          }`,
          error: false,
          busy: false,
        };
      } catch (error) {
        this.scanSongListState = {
          message:
            error instanceof Error && normalizeText(error.message)
              ? error.message
              : "Unable to create song_list.tsv",
          error: true,
          busy: false,
        };
      }

      this.renderScan();
    }

    startScanPolling() {
      this.stopScanPolling();
      this.scanPollInterval = window.setInterval(() => {
        this.refreshScanStatus()
          .then(() => {
            if (
              this.scanState.status !== "running" &&
              this.scanState.status !== "stopping"
            ) {
              this.stopScanPolling();
            }
          })
          .catch(() => {
            this.stopScanPolling();
          });
      }, 600);
    }

    stopScanPolling() {
      if (this.scanPollInterval !== null) {
        window.clearInterval(this.scanPollInterval);
        this.scanPollInterval = null;
      }
    }

    async openBlindtest(blindtestId) {
      this.clearPendingPlayerDraft();
      window.location.assign(`/editor/${blindtestId}`);
    }

    startNewBlindtest() {
      this.clearPendingPlayerDraft();
      window.location.assign("/editor/new");
    }

    async saveBlindtest() {
      const response = await fetch("/api/blindtest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(this.buildBlindtestSavePayload()),
      });
      const payload = await response.json();
      this.hydrateBlindtest(payload.blindtest);
      window.history.replaceState({}, "", this.getEditorPath());
      document.body.dataset.editorMode = "existing";
      document.body.dataset.blindtestId = String(this.blindtest.id);
      this.pageBlindtestId = this.blindtest.id;
      this.renderEditorPage();
    }

    buildBlindtestSongsPayload(includeSongId = true) {
      return this.blindtest.songs.map((slot) => {
        const librarySong =
          Number.isInteger(slot.song_id) && this.librarySongMap.has(slot.song_id)
            ? this.librarySongMap.get(slot.song_id)
            : null;
        const payload = {
          file_path: normalizeText(librarySong && librarySong.file_path) || null,
          order_index: slot.order_index,
          slot_status: slot.slot_status,
          start_sec: slot.start_sec,
          duration_sec: slot.duration_sec,
          source_title: normalizeText(slot.source_title) || null,
          source_artist: normalizeText(slot.source_artist) || null,
          source_album: normalizeText(slot.source_album) || null,
          source_year: slot.source_year === "" ? null : numberOrNull(slot.source_year),
          source_genre: normalizeText(slot.source_genre) || null,
          source_background: normalizeText(slot.source_background) || null,
          override_title: normalizeText(slot.override_title) || null,
          override_artist: normalizeText(slot.override_artist) || null,
          override_album: normalizeText(slot.override_album) || null,
          override_year: slot.override_year === "" ? null : numberOrNull(slot.override_year),
          override_genre: normalizeText(slot.override_genre) || null,
          override_background: normalizeText(slot.override_background) || null,
          custom_hint: normalizeText(slot.custom_hint) || null,
        };
        if (includeSongId) {
          payload.song_id = slot.song_id;
        }
        return payload;
      });
    }

    buildBlindtestSavePayload() {
      return {
        id: this.blindtest.id,
        title: this.blindtest.title,
        background_image: this.blindtest.background_image,
        game_mode: this.blindtest.game_mode,
        pre_play_delay_sec: this.blindtest.pre_play_delay_sec,
        auto_enabled_default: this.blindtest.auto_enabled_default,
        hints_enabled_default: this.blindtest.hints_enabled_default,
        answer_timer_enabled: this.blindtest.answer_timer_enabled,
        answer_duration_sec: this.blindtest.answer_duration_sec,
        round3_step_durations: this.blindtest.round3_step_durations,
        round3_step_gap_sec: this.blindtest.round3_step_gap_sec,
        round3_progression_mode: this.blindtest.round3_progression_mode,
        songs: this.buildBlindtestSongsPayload(true),
      };
    }

    buildBlindtestExportPayload() {
      return {
        format: "blindup_blindtest",
        version: 1,
        blindtest: {
          title: normalizeText(this.blindtest.title) || null,
          background_image: normalizeText(this.blindtest.background_image) || null,
          game_mode: this.blindtest.game_mode,
          pre_play_delay_sec: this.blindtest.pre_play_delay_sec,
          auto_enabled_default: this.blindtest.auto_enabled_default,
          hints_enabled_default: this.blindtest.hints_enabled_default,
          answer_timer_enabled: this.blindtest.answer_timer_enabled,
          answer_duration_sec: this.blindtest.answer_duration_sec,
          round3_step_durations: this.blindtest.round3_step_durations,
          round3_step_gap_sec: this.blindtest.round3_step_gap_sec,
          round3_progression_mode: this.blindtest.round3_progression_mode,
          songs: this.buildBlindtestSongsPayload(true),
        },
      };
    }

    sanitizeExportFilenamePart(value) {
      const sanitized = (normalizeText(value) || "untitled-blindtest")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      return sanitized || "untitled-blindtest";
    }

    getBlindtestExportFilename() {
      return `blindup_${this.sanitizeExportFilenamePart(this.blindtest.title)}.json`;
    }

    triggerJsonDownload(filename, content) {
      const blob = new Blob([content], {
        type: "application/json;charset=utf-8",
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => {
        window.URL.revokeObjectURL(url);
      }, 0);
    }

    async exportBlindtestJson() {
      const filename = this.getBlindtestExportFilename();
      const content = `${JSON.stringify(this.buildBlindtestExportPayload(), null, 2)}\n`;
      if ("showSaveFilePicker" in window) {
        try {
          const fileHandle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [
              {
                description: "JSON files",
                accept: {
                  "application/json": [".json"],
                },
              },
            ],
          });
          const writable = await fileHandle.createWritable();
          await writable.write(content);
          await writable.close();
          return;
        } catch (error) {
          if (error && error.name === "AbortError") {
            return;
          }
        }
      }
      this.triggerJsonDownload(filename, content);
    }

    async pickJsonImportFile() {
      if ("showOpenFilePicker" in window) {
        const [fileHandle] = await window.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: "JSON files",
              accept: {
                "application/json": [".json"],
              },
            },
          ],
        });
        return fileHandle.getFile();
      }

      return new Promise((resolve, reject) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,application/json";
        input.hidden = true;
        input.addEventListener(
          "change",
          () => {
            const [file] = Array.from(input.files || []);
            input.remove();
            if (file) {
              resolve(file);
              return;
            }
            reject(new DOMException("No file selected", "AbortError"));
          },
          { once: true }
        );
        document.body.appendChild(input);
        input.click();
      });
    }

    normalizeImportedNumber(value) {
      const parsed = numberOrNull(value);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return null;
      }
      return parsed;
    }

    normalizeImportedIntegerOrEmpty(value) {
      const parsed = numberOrNull(value);
      if (!Number.isInteger(parsed)) {
        return "";
      }
      return parsed;
    }

    buildImportedSongSlot(rawSong, orderIndex) {
      const resolvedSongId = this.resolveImportedSongId(rawSong);
      const hasLibrarySong = Number.isInteger(resolvedSongId) && this.librarySongMap.has(resolvedSongId);
      const sourceSnapshot = hasLibrarySong ? this.snapshotFromLibrarySong(resolvedSongId) : null;
      let slotStatus = normalizeText(rawSong && rawSong.slot_status);
      if (slotStatus !== "ok" && slotStatus !== "missing" && slotStatus !== "pending") {
        slotStatus = null;
      }

      const songId = hasLibrarySong ? resolvedSongId : null;
      if (songId === null) {
        slotStatus = "missing";
      } else if (slotStatus === null || slotStatus === "pending") {
        slotStatus = "ok";
      }

      return {
        slot_id: this.nextSlotId++,
        song_id: songId,
        order_index: orderIndex,
        slot_status: slotStatus,
        start_sec: this.normalizeImportedNumber(rawSong && rawSong.start_sec),
        duration_sec: this.normalizeImportedNumber(rawSong && rawSong.duration_sec),
        source_title:
          normalizeText(rawSong && rawSong.source_title) ||
          normalizeText(sourceSnapshot && sourceSnapshot.source_title) ||
          "",
        source_artist:
          normalizeText(rawSong && rawSong.source_artist) ||
          normalizeText(sourceSnapshot && sourceSnapshot.source_artist) ||
          "",
        source_album:
          normalizeText(rawSong && rawSong.source_album) ||
          normalizeText(sourceSnapshot && sourceSnapshot.source_album) ||
          "",
        source_year:
          this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.source_year) !== ""
            ? this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.source_year)
            : sourceSnapshot && sourceSnapshot.source_year !== undefined
              ? sourceSnapshot.source_year
              : "",
        source_genre:
          normalizeText(rawSong && rawSong.source_genre) ||
          normalizeText(sourceSnapshot && sourceSnapshot.source_genre) ||
          "",
        source_background: normalizeText(rawSong && rawSong.source_background) || "",
        override_title: normalizeText(rawSong && rawSong.override_title) || "",
        override_artist: normalizeText(rawSong && rawSong.override_artist) || "",
        override_album: normalizeText(rawSong && rawSong.override_album) || "",
        override_year: this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.override_year),
        override_genre: normalizeText(rawSong && rawSong.override_genre) || "",
        override_background: normalizeText(rawSong && rawSong.override_background) || "",
        custom_hint: normalizeText(rawSong && rawSong.custom_hint) || "",
      };
    }

    extractImportedSongs(payload) {
      if (payload && Array.isArray(payload.songs)) {
        return payload.songs;
      }
      if (payload && payload.blindtest && Array.isArray(payload.blindtest.songs)) {
        return payload.blindtest.songs;
      }
      return [];
    }

    extractImportedBlindtest(payload) {
      if (payload && payload.blindtest && typeof payload.blindtest === "object") {
        return payload.blindtest;
      }
      if (payload && typeof payload === "object") {
        return payload;
      }
      return null;
    }

    normalizeImportedSlotStatus(value, fallback = "missing") {
      const slotStatus = normalizeText(value);
      if (slotStatus === "ok" || slotStatus === "missing" || slotStatus === "pending") {
        return slotStatus;
      }
      return fallback;
    }

    buildImportedSongPayload(rawSong, orderIndex) {
      const resolvedSongId = this.resolveImportedSongId(rawSong);
      return {
        song_id: Number.isInteger(resolvedSongId) ? resolvedSongId : null,
        order_index: Number.isInteger(numberOrNull(rawSong && rawSong.order_index))
          ? numberOrNull(rawSong && rawSong.order_index)
          : orderIndex,
        slot_status: this.normalizeImportedSlotStatus(rawSong && rawSong.slot_status),
        start_sec: this.normalizeImportedNumber(rawSong && rawSong.start_sec),
        duration_sec: this.normalizeImportedNumber(rawSong && rawSong.duration_sec),
        source_title: normalizeText(rawSong && rawSong.source_title) || null,
        source_artist: normalizeText(rawSong && rawSong.source_artist) || null,
        source_album: normalizeText(rawSong && rawSong.source_album) || null,
        source_year:
          this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.source_year) === ""
            ? null
            : this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.source_year),
        source_genre: normalizeText(rawSong && rawSong.source_genre) || null,
        source_background: normalizeText(rawSong && rawSong.source_background) || null,
        override_title: normalizeText(rawSong && rawSong.override_title) || null,
        override_artist: normalizeText(rawSong && rawSong.override_artist) || null,
        override_album: normalizeText(rawSong && rawSong.override_album) || null,
        override_year:
          this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.override_year) === ""
            ? null
            : this.normalizeImportedIntegerOrEmpty(rawSong && rawSong.override_year),
        override_genre: normalizeText(rawSong && rawSong.override_genre) || null,
        override_background: normalizeText(rawSong && rawSong.override_background) || null,
        custom_hint: normalizeText(rawSong && rawSong.custom_hint) || null,
      };
    }

    resolveImportedSongId(rawSong) {
      const importedSongId = numberOrNull(rawSong && rawSong.song_id);
      if (Number.isInteger(importedSongId) && this.librarySongMap.has(importedSongId)) {
        return importedSongId;
      }
      const importedFilePath = normalizeText(rawSong && rawSong.file_path);
      if (importedFilePath && this.librarySongPathMap.has(importedFilePath)) {
        return this.librarySongPathMap.get(importedFilePath).id;
      }
      return null;
    }

    buildImportedBlindtestSavePayload(payload) {
      const rawBlindtest = this.extractImportedBlindtest(payload);
      if (rawBlindtest === null) {
        return null;
      }
      const defaults = this.createDefaultBlindtest();
      const rawSongs = this.extractImportedSongs(rawBlindtest);
      return {
        id: null,
        title: normalizeText(rawBlindtest.title) || "",
        background_image: normalizeText(rawBlindtest.background_image) || null,
        game_mode:
          rawBlindtest.game_mode === "blindup" ? "blindup" : defaults.game_mode,
        pre_play_delay_sec:
          this.normalizeImportedNumber(rawBlindtest.pre_play_delay_sec) ??
          defaults.pre_play_delay_sec,
        auto_enabled_default:
          typeof rawBlindtest.auto_enabled_default === "boolean"
            ? rawBlindtest.auto_enabled_default
            : defaults.auto_enabled_default,
        hints_enabled_default:
          typeof rawBlindtest.hints_enabled_default === "boolean"
            ? rawBlindtest.hints_enabled_default
            : defaults.hints_enabled_default,
        answer_timer_enabled:
          typeof rawBlindtest.answer_timer_enabled === "boolean"
            ? rawBlindtest.answer_timer_enabled
            : defaults.answer_timer_enabled,
        answer_duration_sec:
          this.normalizeImportedNumber(rawBlindtest.answer_duration_sec) ??
          defaults.answer_duration_sec,
        round3_step_durations:
          normalizeText(rawBlindtest.round3_step_durations) ||
          defaults.round3_step_durations,
        round3_step_gap_sec:
          this.normalizeImportedNumber(rawBlindtest.round3_step_gap_sec) ??
          defaults.round3_step_gap_sec,
        round3_progression_mode:
          rawBlindtest.round3_progression_mode === "continuous"
            ? "continuous"
            : defaults.round3_progression_mode,
        songs: rawSongs.map((song, index) => this.buildImportedSongPayload(song, index)),
      };
    }

    insertImportedSongSlots(importedSlots) {
      if (importedSlots.length === 0) {
        return;
      }
      const activeIndex = this.getActiveSlotIndex();
      const insertIndex = activeIndex === -1 ? this.blindtest.songs.length : activeIndex + 1;
      this.blindtest.songs.splice(insertIndex, 0, ...importedSlots);
      this.reindexSongs();
      this.setActiveSlot(importedSlots[0].slot_id);
      this.scrollSongListToActiveSlot();
    }

    async importSongsFromJson() {
      try {
        await this.ensureSongsLoaded();
        const file = await this.pickJsonImportFile();
        const content = await file.text();
        const payload = JSON.parse(content);
        const rawSongs = this.extractImportedSongs(payload);
        if (rawSongs.length === 0) {
          window.alert("No songs were found in this JSON file.");
          return;
        }
        const importedSlots = rawSongs.map((song, index) =>
          this.buildImportedSongSlot(song, index)
        );
        this.insertImportedSongSlots(importedSlots);
      } catch (error) {
        if (error && error.name === "AbortError") {
          return;
        }
        console.error("Unable to import songs from JSON", error);
        window.alert("Unable to import songs from this JSON file.");
      }
    }

    async importBlindtestFromJson() {
      try {
        await this.ensureSongsLoaded();
        const file = await this.pickJsonImportFile();
        const content = await file.text();
        const payload = JSON.parse(content);
        const savePayload = this.buildImportedBlindtestSavePayload(payload);
        if (savePayload === null) {
          window.alert("No blindtest payload was found in this JSON file.");
          return;
        }
        const response = await fetch("/api/blindtest", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(savePayload),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        await this.refreshBlindtests();
      } catch (error) {
        if (error && error.name === "AbortError") {
          return;
        }
        console.error("Unable to import blindtest from JSON", error);
        window.alert("Unable to create a new blindtest from this JSON file.");
      }
    }

    showHomeView() {
      this.clearPendingPlayerDraft();
      window.location.assign("/home");
    }

    showScanView() {
      this.clearPendingPlayerDraft();
      window.location.assign("/scan");
    }

    showAudioTagEditorView() {
      this.clearPendingPlayerDraft();
      window.location.assign("/audio-tags");
    }

    showEditorView() {
      if (this.page === "player") {
        window.sessionStorage.setItem(RESTORE_EDITOR_DRAFT_STORAGE_KEY, "1");
        const returnUrl =
          window.sessionStorage.getItem(PLAYER_RETURN_URL_STORAGE_KEY) || "/editor/new";
        window.location.assign(returnUrl);
        return;
      }

      window.location.assign(this.getEditorPath());
    }

    showPlayerView() {
      this.currentView = "player";
      this.elements.pageTitle.textContent = "Blindtest player";
    }

    launchPlayer() {
      window.sessionStorage.setItem(
        PLAYER_DRAFT_STORAGE_KEY,
        JSON.stringify(this.blindtest)
      );
      window.sessionStorage.setItem(PLAYER_RETURN_URL_STORAGE_KEY, this.getEditorPath());
      window.sessionStorage.setItem(RESTORE_EDITOR_DRAFT_STORAGE_KEY, "1");
      window.location.assign("/player");
    }

    buildPlayerSongs() {
      return this.blindtest.songs.map((slot) => {
        const source = this.getSlotSource(slot);
        return {
          ...slot,
          source,
        };
      });
    }

    buildPlayerRoundOrder(playerSongs, storedOrder) {
      const songBySlotId = new Map(playerSongs.map((song) => [song.slot_id, song]));
      return this.mergeRoundOrder(
        storedOrder,
        playerSongs.map((song) => song.slot_id),
        false
      )
        .map((slotId) => songBySlotId.get(slotId) || null)
        .filter((song) => song !== null);
    }

    handlePlayerKeydown(event) {
      if (this.currentView !== "player") {
        return;
      }
      if (this.isPlayerExitModalOpen()) {
        if (event.key === "Escape") {
          event.preventDefault();
          this.closePlayerExitModal();
        }
        return;
      }
      if (this.playerState === null) {
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      const key = event.key;
      if (key === " ") {
        event.preventDefault();
        this.togglePlayerPlayback();
        return;
      }
      if (key === "ArrowRight" || key === "ArrowDown") {
        event.preventDefault();
        this.handlePlayerNext();
        return;
      }
      if (key === "ArrowLeft" || key === "ArrowUp" || key === "Backspace") {
        event.preventDefault();
        this.handlePlayerPrevious();
        return;
      }
      if (key === "Escape") {
        event.preventDefault();
        this.handlePlayerEscapeShortcut();
        return;
      }
      if (key.toLowerCase() === "i" || key.toLowerCase() === "h") {
        event.preventDefault();
        this.togglePlayerHints();
        return;
      }
      if (key.toLowerCase() === "a") {
        event.preventDefault();
        this.togglePlayerAuto();
        return;
      }
      if (key.toLowerCase() === "q") {
        event.preventDefault();
        this.openPlayerExitModal();
        return;
      }
      if (key === "Enter" || key.toLowerCase() === "n" || key.toLowerCase() === "d") {
        event.preventDefault();
        this.advanceRound3Step();
      }
    }

    isPlayerExitModalOpen() {
      return (
        this.playerElements.exitModal !== null &&
        this.playerElements.exitModal.hidden === false
      );
    }

    openPlayerExitModal() {
      if (this.playerElements.exitModal === null || this.isPlayerExitModalOpen()) {
        return;
      }

      this.playerExitReturnFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.playerElements.exitModal.hidden = false;
      document.body.classList.add("modal-open");
      if (this.playerElements.cancelExitButton !== null) {
        this.playerElements.cancelExitButton.focus();
      }
    }

    closePlayerExitModal() {
      if (this.playerElements.exitModal === null || !this.isPlayerExitModalOpen()) {
        return;
      }

      this.playerElements.exitModal.hidden = true;
      document.body.classList.remove("modal-open");
      if (this.playerExitReturnFocus instanceof HTMLElement) {
        this.playerExitReturnFocus.focus();
      }
      this.playerExitReturnFocus = null;
    }

    confirmPlayerExit() {
      this.closePlayerExitModal();
      this.showEditorView();
    }

    togglePlayerAuto() {
      if (this.playerState === null) {
        return;
      }
      this.playerState.auto_enabled = !this.playerState.auto_enabled;
      if (
        this.playerState.panel === "La la la..." &&
        this.playerState.current_round === 3
      ) {
        this.enterCurrentPlayerPanel();
        return;
      }
      this.updatePlayerControls();
    }

    togglePlayerHints() {
      if (this.playerState === null) {
        return;
      }
      this.playerState.hints_visible = !this.playerState.hints_visible;
      this.updatePlayerControls();
      this.renderPlayerHints();
    }

    handlePlayerEscapeShortcut() {
      if (this.playerState === null) {
        return;
      }

      if (this.playerState.hints_visible) {
        this.togglePlayerHints();
        return;
      }

      this.openPlayerExitModal();
    }

    togglePlayerPlayback() {
      if (
        this.playerState === null ||
        this.playerState.panel !== "La la la..." ||
        this.playerTeaserSession === null ||
        this.playerTeaserSession.status === "finished"
      ) {
        return;
      }

      if (this.playerTeaserSession.status === "paused") {
        this.resumeTeaserSession();
        return;
      }

      this.pauseTeaserSession();
    }

    handlePlayerPrevious() {
      if (this.playerHistory.length === 0) {
        return;
      }
      this.playerState = this.playerHistory.pop();
      this.enterCurrentPlayerPanel();
    }

    handlePlayerNext() {
      if (this.playerState === null) {
        return;
      }

      if (this.playerState.panel === "end") {
        this.openPlayerExitModal();
        return;
      }

      if (this.playerState.panel === "waiting") {
        this.pushPlayerHistory();
        if (this.getSongsForRound(1).length === 0) {
          this.playerState.panel = "end";
        } else {
          this.playerState.panel = "La la la...";
        }
        this.playerState.current_round = 1;
        this.playerState.current_song_index = 0;
        this.playerState.round3_step_index = 0;
        this.enterCurrentPlayerPanel();
        return;
      }

      if (this.playerState.panel === "round_transition") {
        this.pushPlayerHistory();
        this.playerState.panel = "La la la...";
        this.playerState.current_song_index = 0;
        this.playerState.round3_step_index = 0;
        this.enterCurrentPlayerPanel();
        return;
      }

      if (this.playerState.panel === "La la la...") {
        this.pushPlayerHistory();
        this.playerState.panel = "answer";
        this.enterCurrentPlayerPanel();
        return;
      }

      if (this.playerState.panel === "answer") {
        this.pushPlayerHistory();
        this.advanceAfterAnswer();
      }
    }

    pushPlayerHistory() {
      if (this.playerState === null) {
        return;
      }
      this.playerHistory.push(JSON.parse(JSON.stringify(this.playerState)));
    }

    advanceAfterAnswer() {
      if (this.playerState === null) {
        return;
      }

      const roundSongs = this.getSongsForRound(this.playerState.current_round);
      if (this.playerState.current_song_index + 1 < roundSongs.length) {
        this.playerState.current_song_index += 1;
        this.playerState.panel = "La la la...";
        this.playerState.round3_step_index = 0;
        this.enterCurrentPlayerPanel();
        return;
      }

      if (this.playerState.mode === "blindup" && this.playerState.current_round < 3) {
        this.playerState.current_round += 1;
        this.playerState.current_song_index = 0;
        this.playerState.round3_step_index = 0;
        this.playerState.panel = "round_transition";
        this.enterCurrentPlayerPanel();
        return;
      }

      this.playerState.panel = "end";
      this.enterCurrentPlayerPanel();
    }

    advanceRound3Step() {
      if (
        this.playerState === null ||
        this.playerState.panel !== "La la la..." ||
        this.playerState.current_round !== 3
      ) {
        return;
      }

      const steps = this.getRound3Steps();
      if (this.playerState.round3_step_index >= steps.length - 1) {
        return;
      }

      this.playerState.round3_step_index += 1;
      this.enterCurrentPlayerPanel();
    }

    enterCurrentPlayerPanel() {
      this.stopPlayerPlayback();
      this.playerPanelToken += 1;
      this.playerHintDefinitions = [];
      this.playerHintRevealCount = 0;
      this.clearPlayerError();
      this.renderPlayerBase();

      if (this.playerState === null) {
        this.playerTeaserSession = null;
        this.updatePlayerControls();
        return;
      }

      if (this.playerState.panel !== "La la la...") {
        this.playerTeaserSession = null;
      }
      this.updatePlayerControls();
      const isTightGameplayPanel =
        this.playerState.panel === "La la la..." || this.playerState.panel === "answer";
      if (this.playerElements.overlay !== null) {
        this.playerElements.overlay.classList.toggle("is-tight-gameplay", isTightGameplayPanel);
      }
      if (this.playerElements.stage !== null) {
        this.playerElements.stage.classList.toggle("is-tight-gameplay", isTightGameplayPanel);
      }

      const song = this.getCurrentPlayerSong();
      if (this.playerState.panel === "waiting") {
        this.setPlayerBackground(this.blindtest.background_image);
        this.playerElements.panelLabel.textContent = "Waiting";
        this.setPlayerMainTitleText(this.blindtest.title || "BLINDUP");
        return;
      }

      if (this.playerState.panel === "round_transition") {
        this.setPlayerBackground(this.blindtest.background_image);
        this.playerElements.panelLabel.textContent = "Round transition";
        this.setPlayerMainTitleText(
          ROUND_TRANSITION_TITLES[this.playerState.current_round] || "Round"
        );
        return;
      }

      if (this.playerState.panel === "La la la...") {
        this.setPlayerBackground(
          this.playerState.current_round === 3
            ? ""
            : this.getSongBackground(song) || this.blindtest.background_image
        );
        this.playerElements.panelLabel.textContent = "La la la...";
        this.setPlayerMainTitleText(this.getPlayerModeLabel());
        if (this.playerState.current_round === 3) {
          this.renderPlayerStageMeta(
            `Step ${this.playerState.round3_step_index + 1} / ${this.getRound3Steps().length}`
          );
        }
        if (song !== null) {
          this.startTeaserPanel(this.playerPanelToken, song);
        }
        return;
      }

      if (this.playerState.panel === "answer") {
        this.setPlayerBackground(
          this.playerState.current_round === 3
            ? ""
            : this.getSongBackground(song) || this.blindtest.background_image
        );
        this.playerElements.panelLabel.textContent = "Answer";
        if (song !== null) {
          this.fillPlayerAnswer(song);
          this.startAnswerPanel(this.playerPanelToken, song);
        }
        return;
      }

      this.setPlayerBackground(this.blindtest.background_image);
      this.playerElements.panelLabel.textContent = "End";
      this.renderPlayerMainLogo();
    }

    renderPlayerBase() {
      this.clearPlayerStageMeta();
      this.clearPlayerAnswer();
      this.playerElements.hints.hidden = true;
      this.playerElements.hints.innerHTML = "";
      this.playerElements.countdown.hidden = true;
      this.playerElements.countdown.textContent = "";
      this.playerElements.error.hidden = true;
      this.playerElements.roundLabel.textContent = "Blindtest player";
      this.playerElements.position.textContent = this.getPlayerPositionText();
    }

    renderPlayerStageMeta(text) {
      if (this.playerElements.stageMetaHost === null) {
        return;
      }
      const meta = document.createElement("p");
      meta.className = "player-stage-meta";
      meta.textContent = text;
      this.playerElements.stageMetaHost.replaceChildren(meta);
    }

    clearPlayerStageMeta() {
      if (this.playerElements.stageMetaHost !== null) {
        this.playerElements.stageMetaHost.replaceChildren();
      }
    }

    setPlayerMainTitleText(text) {
      this.playerElements.mainTitle.classList.remove("is-logo");
      this.playerElements.mainTitle.textContent = text;
    }

    renderPlayerMainLogo() {
      const image = document.createElement("img");
      image.src = "/static/brand/blindup-dark.png";
      image.alt = "BlindUp";
      this.playerElements.mainTitle.classList.add("is-logo");
      this.playerElements.mainTitle.replaceChildren(image);
    }

    updatePlayerControls() {
      const autoEnabled = this.playerState !== null && this.playerState.auto_enabled;
      const hintsVisible = this.playerState !== null && this.playerState.hints_visible;
      this.playerElements.autoButton.textContent = `Auto: ${autoEnabled ? "on" : "off"}`;
      this.playerElements.hintsButton.textContent = `Hints: ${hintsVisible ? "shown" : "hidden"}`;
      this.playerElements.autoButton.classList.toggle("is-active", autoEnabled);
      this.playerElements.hintsButton.classList.toggle("is-active", hintsVisible);
      this.playerElements.prevButton.disabled = this.playerHistory.length === 0;
      const showStep =
        this.playerState !== null &&
        this.playerState.panel === "La la la..." &&
        this.playerState.current_round === 3 &&
        !this.playerState.auto_enabled;
      this.playerElements.stepButton.hidden = !showStep;
      this.playerElements.stepButton.disabled =
        !showStep ||
        this.playerState.round3_step_index >= this.getRound3Steps().length - 1;

      const showPlayPause =
        this.playerState !== null &&
        this.playerState.panel === "La la la..." &&
        this.playerTeaserSession !== null &&
        this.playerTeaserSession.status !== "finished";
      this.playerElements.playPauseButton.hidden = !showPlayPause;
      this.playerElements.playPauseButton.disabled = !showPlayPause;
      this.playerElements.playPauseButton.textContent =
        showPlayPause && this.playerTeaserSession.status === "paused" ? "Play" : "Pause";
    }

    getPlayerPositionText() {
      if (this.playerState === null) {
        return "";
      }

      if (this.playerState.panel === "waiting" || this.playerState.panel === "end") {
        return "";
      }

      const roundSongs = this.getSongsForRound(this.playerState.current_round);
      const totalSongs = roundSongs.length;
      const songIndex = Math.min(this.playerState.current_song_index + 1, totalSongs);
      return `Round ${this.playerState.current_round} • Song ${songIndex} / ${totalSongs}`;
    }

    getSongsForRound(roundNumber) {
      if (roundNumber === 1) {
        return this.playerOrders[1];
      }
      if (this.playerState !== null && this.playerState.mode !== "blindup") {
        return [];
      }
      return this.playerOrders[roundNumber] || [];
    }

    getCurrentPlayerSong() {
      if (this.playerState === null) {
        return null;
      }

      return this.getSongsForRound(this.playerState.current_round)[
        this.playerState.current_song_index
      ] || null;
    }

    getSongDisplay(song) {
      return {
        title:
          normalizeText(song.override_title) ||
          normalizeText(song.source.title) ||
          "Missing song",
        artist:
          normalizeText(song.override_artist) ||
          normalizeText(song.source.artist) ||
          "",
        album:
          normalizeText(song.override_album) ||
          normalizeText(song.source.album) ||
          "",
        year:
          song.override_year !== "" && song.override_year !== null && song.override_year !== undefined
            ? String(song.override_year)
            : song.source.year === null || song.source.year === undefined
              ? ""
              : String(song.source.year),
        genre:
          normalizeText(song.override_genre) ||
          normalizeText(song.source.genre) ||
          "",
      };
    }

    getSongBackground(song) {
      return (
        normalizeText(song.override_background) ||
        normalizeText(song.source.background_image) ||
        ""
      );
    }

    getSongArtwork(song) {
      return (
        normalizeText(song.override_background) ||
        normalizeText(song.source.cover_path) ||
        normalizeText(song.source.background_image) ||
        ""
      );
    }

    getSongHintCover(song) {
      return normalizeText(song.source.cover_path) || "";
    }

    getSongAnswerCover(song) {
      return normalizeText(song.source.cover_path) || "";
    }

    getPlayerModeLabel() {
      return this.blindtest.game_mode === "blindup" ? "BLIND UP" : "BLIND TEST";
    }

    setPlayerBackground(imagePath) {
      const background = this.playerElements.background;
      const normalizedPath = normalizeText(imagePath);
      if (normalizedPath) {
        background.style.backgroundImage = `url("${normalizedPath}"), radial-gradient(circle at top, rgba(247, 224, 186, 0.8), transparent 35%), linear-gradient(180deg, rgba(36, 28, 19, 0.9), rgba(70, 45, 26, 0.82))`;
        background.classList.add("has-image");
        return;
      }
      background.style.backgroundImage = "";
      background.classList.remove("has-image");
    }

    getRound3Steps() {
      const parsed = `${this.blindtest.round3_step_durations || ""}`
        .split(",")
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isFinite(value) && value > 0);
      return parsed.length > 0 ? parsed : [0.5];
    }

    getTeaserPlayback(song) {
      const start = Number.isFinite(song.start_sec) ? song.start_sec : 0;
      const duration = Number.isFinite(song.duration_sec) ? song.duration_sec : 0;
      if (this.playerState.current_round === 1) {
        return { start, duration, reverse: false };
      }
      if (this.playerState.current_round === 2) {
        return { start, duration, reverse: true };
      }

      const steps = this.getRound3Steps();
      const index = clamp(this.playerState.round3_step_index, 0, steps.length - 1);
      const stepDuration = steps[index];
      if (this.blindtest.round3_progression_mode === "continuous") {
        const offset = steps.slice(0, index).reduce((sum, value) => sum + value, 0);
        return {
          start: start + offset,
          duration: stepDuration,
          reverse: false,
        };
      }

      return { start, duration: stepDuration, reverse: false };
    }

    getPrePlayDelay() {
      if (this.playerState !== null && this.playerState.current_round === 3) {
        if (!this.playerState.auto_enabled) {
          return 0;
        }
        return Math.max(0, this.blindtest.round3_step_gap_sec || 0);
      }
      return Math.max(0, this.blindtest.pre_play_delay_sec || 0);
    }

    startTeaserPanel(token, song) {
      if (this.isSlotMissing(song)) {
        this.playerTeaserSession = null;
        this.playerHintDefinitions = [];
        this.playerHintRevealCount = 0;
        this.renderPlayerHints();
        this.showPlayerError();
        this.updatePlayerControls();
        return;
      }

      const playback = this.getTeaserPlayback(song);
      this.playerHintDefinitions = this.buildPlayerHints(song);
      this.playerHintRevealCount = 0;
      this.renderPlayerHints();
      const delay = this.getPrePlayDelay();
      this.playerTeaserSession = {
        token,
        song_id: song.song_id,
        playback,
        delay_remaining_sec: delay,
        playback_elapsed_sec: 0,
        status: "playing",
        phase: delay > 0 ? "delay" : "audio",
        phase_started_at: Date.now(),
      };
      this.updatePlayerControls();
      if (delay > 0) {
        this.startCountdown(delay, token);
        this.playerPrePlayTimeout = window.setTimeout(() => {
          if (
            token !== this.playerPanelToken ||
            this.playerTeaserSession === null ||
            this.playerTeaserSession.token !== token ||
            this.playerTeaserSession.status !== "playing"
          ) {
            return;
          }
          this.beginTeaserAudioPhase();
        }, delay * 1000);
        return;
      }
      this.beginTeaserAudioPhase();
    }

    beginTeaserAudioPhase() {
      const session = this.playerTeaserSession;
      if (session === null) {
        return;
      }

      session.phase = "audio";
      session.phase_started_at = Date.now();
      const remainingDuration = Math.max(0, session.playback.duration - session.playback_elapsed_sec);
      const shouldShowAudioCountdown = !(
        this.playerState !== null && this.playerState.current_round === 3
      );
      if (shouldShowAudioCountdown) {
        this.startCountdown(remainingDuration, session.token);
      } else {
        this.clearCountdown();
      }

      this.startHintTracking(session.playback.duration, session.token, session.playback_elapsed_sec);
      if (remainingDuration <= 0) {
        session.status = "finished";
        this.updatePlayerControls();
        this.handleTeaserPlaybackComplete(session.token);
        return;
      }

      if (session.playback.reverse) {
        this.playReverseSegment(
          session.song_id,
          session.playback.start,
          remainingDuration,
          session.token,
          () => {
            this.finishTeaserSession(session.token);
          }
        );
        return;
      }

      this.playNormalAudio(
        session.song_id,
        session.playback.start + session.playback_elapsed_sec,
        session.playback.start + session.playback.duration,
        session.token,
        () => {
          this.finishTeaserSession(session.token);
        }
      );
    }

    finishTeaserSession(token) {
      if (this.playerTeaserSession !== null && this.playerTeaserSession.token === token) {
        this.playerTeaserSession.playback_elapsed_sec = this.playerTeaserSession.playback.duration;
        this.playerTeaserSession.status = "finished";
        this.playerTeaserSession.phase = "finished";
      }
      this.updatePlayerControls();
      this.handleTeaserPlaybackComplete(token);
    }

    pauseTeaserSession() {
      const session = this.playerTeaserSession;
      if (session === null || session.status !== "playing") {
        return;
      }

      const elapsedSincePhaseStart = (Date.now() - session.phase_started_at) / 1000;
      if (session.phase === "delay") {
        session.delay_remaining_sec = Math.max(0, session.delay_remaining_sec - elapsedSincePhaseStart);
      } else if (session.phase === "audio") {
        session.playback_elapsed_sec = Math.min(
          session.playback.duration,
          session.playback_elapsed_sec + elapsedSincePhaseStart
        );
      }

      session.status = "paused";
      this.stopPlayerPlayback();
      this.updatePlayerControls();
    }

    resumeTeaserSession() {
      const session = this.playerTeaserSession;
      if (session === null || session.status !== "paused") {
        return;
      }

      session.status = "playing";
      session.phase_started_at = Date.now();
      if (session.phase === "delay") {
        this.startCountdown(session.delay_remaining_sec, session.token);
        this.playerPrePlayTimeout = window.setTimeout(() => {
          if (
            this.playerTeaserSession === null ||
            this.playerTeaserSession.token !== session.token ||
            this.playerTeaserSession.status !== "playing"
          ) {
            return;
          }
          this.beginTeaserAudioPhase();
        }, session.delay_remaining_sec * 1000);
      } else if (session.phase === "audio") {
        this.beginTeaserAudioPhase();
      }
      this.updatePlayerControls();
    }

    handleTeaserPlaybackComplete(token) {
      if (token !== this.playerPanelToken || this.playerState === null) {
        return;
      }

      if (!this.playerState.auto_enabled) {
        return;
      }

      if (
        this.playerState.current_round === 3 &&
        this.playerState.round3_step_index < this.getRound3Steps().length - 1
      ) {
        this.playerState.round3_step_index += 1;
        this.enterCurrentPlayerPanel();
        return;
      }

      this.pushPlayerHistory();
      this.playerState.panel = "answer";
      this.enterCurrentPlayerPanel();
    }

    buildPlayerHints(song) {
      if (this.playerState === null) {
        return [];
      }

      const display = this.getSongDisplay(song);
      const cover = this.getSongHintCover(song);
      if (this.playerState.current_round === 3) {
        return [];
      }

      if (this.playerState.current_round === 2) {
        return isRenderableHintText(song.custom_hint)
          ? [{ label: "Hint", type: "text", value: normalizeText(song.custom_hint) }]
          : [];
      }

      const hints = [];
      if (isRenderableHintText(song.custom_hint)) {
        hints.push({ label: "Hint", type: "text", value: normalizeText(song.custom_hint) });
      }
      if (isRenderableHintText(display.year)) {
        hints.push({ label: "Year", type: "text", value: display.year });
      }
      if (isRenderableHintText(display.genre)) {
        hints.push({ label: "Genre", type: "text", value: display.genre });
      }
      if (isRenderableHintText(display.album)) {
        hints.push({ label: "Album", type: "text", value: display.album });
      }
      if (cover) {
        hints.push({ label: "Cover", type: "cover", value: cover });
      }
      if (isRenderableHintText(display.artist)) {
        hints.push({ label: "Artist", type: "text", value: display.artist });
      }
      return hints;
    }

    renderPlayerHints() {
      if (
        this.playerState === null ||
        !this.playerState.hints_visible ||
        this.playerHintRevealCount === 0
      ) {
        this.playerElements.hints.classList.remove(
          "has-background",
          "has-custom-hint",
          "has-cover-hint",
          "has-standard-hints"
        );
        this.playerElements.hints.hidden = true;
        this.playerElements.hints.innerHTML = "";
        return;
      }

      const hints = this.playerHintDefinitions.slice(0, this.playerHintRevealCount);
      if (hints.length === 0) {
        this.playerElements.hints.classList.remove(
          "has-background",
          "has-custom-hint",
          "has-cover-hint",
          "has-standard-hints"
        );
        this.playerElements.hints.hidden = true;
        this.playerElements.hints.innerHTML = "";
        return;
      }

      this.playerElements.hints.hidden = false;
      this.playerElements.hints.innerHTML = "";
      const coverHint = hints.find((hint) => hint.type === "cover") || null;
      const customHint =
        hints.find((hint) => hint.type === "text" && hint.label === "Hint") || null;
      const standardHints = hints.filter((hint) => hint !== coverHint && hint !== customHint);
      const textList = document.createElement("div");
      textList.className = "player-hints-list";

      this.playerElements.hints.classList.toggle("has-background", coverHint !== null);
      this.playerElements.hints.classList.toggle("has-custom-hint", customHint !== null);
      this.playerElements.hints.classList.toggle("has-cover-hint", coverHint !== null);
      this.playerElements.hints.classList.toggle("has-standard-hints", standardHints.length > 0);

      const createTextHintNode = (hint, className) => {
        const hintNode = document.createElement("div");
        hintNode.className = className;
        const label = document.createElement("span");
        label.className = "player-hint-label";
        label.textContent = hint.label;
        hintNode.appendChild(label);
        const value = document.createElement("div");
        appendMultilineText(value, hint.value);
        hintNode.appendChild(value);
        return hintNode;
      };

      if (customHint !== null) {
        this.playerElements.hints.appendChild(
          createTextHintNode(customHint, "player-hint player-hint-featured player-hint-custom")
        );
      }

      for (const hint of standardHints) {
        textList.appendChild(createTextHintNode(hint, "player-hint player-hint-standard"));
      }

      if (standardHints.length > 0) {
        this.playerElements.hints.appendChild(textList);
      }

      if (coverHint !== null) {
        const coverNode = document.createElement("div");
        coverNode.className = "player-hint player-hint-background";
        const label = document.createElement("span");
        label.className = "player-hint-label";
        label.textContent = coverHint.label;
        const image = document.createElement("img");
        image.alt = coverHint.label;
        image.src = coverHint.value;
        coverNode.appendChild(label);
        coverNode.appendChild(image);
        this.playerElements.hints.appendChild(coverNode);
      }
    }

    startHintTracking(durationSec, token, initialElapsedSec = 0) {
      const startedAt = Date.now();
      if (this.playerHintInterval !== null) {
        window.clearInterval(this.playerHintInterval);
      }
      this.playerHintInterval = window.setInterval(() => {
        if (token !== this.playerPanelToken) {
          return;
        }
        const elapsedSec = Math.min(
          durationSec,
          initialElapsedSec + (Date.now() - startedAt) / 1000
        );
        const revealCount = Math.min(
          this.playerHintDefinitions.length,
          Math.floor(elapsedSec / 5)
        );
        if (revealCount !== this.playerHintRevealCount) {
          this.playerHintRevealCount = revealCount;
          this.renderPlayerHints();
        }
      }, 150);
    }

    fillPlayerAnswer(song) {
      const display = this.getSongDisplay(song);
      const answer = this.ensurePlayerAnswerElements();
      this.playerElements.mainTitle.textContent = display.title;
      this.setPlayerAnswerField(answer.title, display.title);
      this.setPlayerAnswerField(answer.artist, display.artist);
      this.setPlayerAnswerField(answer.album, display.album);
      this.setPlayerAnswerField(answer.year, display.year);
      this.setPlayerAnswerField(answer.genre, display.genre);
      answer.background.innerHTML = "";
      const coverPath = this.getSongAnswerCover(song);
      answer.background.hidden = !coverPath;
      if (coverPath) {
        const image = document.createElement("img");
        image.src = coverPath;
        image.alt = display.title;
        answer.background.appendChild(image);
      }
    }

    setPlayerAnswerField(field, value) {
      const normalized = normalizeText(value);
      const shouldRender = isRenderableHintText(normalized);
      const item = field.closest(".player-answer-item");
      if (item !== null) {
        item.hidden = !shouldRender;
      }
      field.textContent = shouldRender ? normalized : "";
    }

    ensurePlayerAnswerElements() {
      if (this.playerAnswerElements !== null) {
        return this.playerAnswerElements;
      }

      const host = this.playerElements.answerHost;
      if (host === null) {
        return {
          background: document.createElement("div"),
          title: document.createElement("dd"),
          artist: document.createElement("dd"),
          album: document.createElement("dd"),
          year: document.createElement("dd"),
          genre: document.createElement("dd"),
        };
      }

      const background = document.createElement("div");
      background.id = "player-background-tile";
      background.className = "player-background-tile";

      const row = document.createElement("div");
      row.className = "player-answer-row";
      row.appendChild(background);

      const fields = [
        ["Title", "player-answer-title", "title"],
        ["Artist", "player-answer-artist", "artist"],
        ["Album", "player-answer-album", "album"],
        ["Year", "player-answer-year", "year"],
        ["Genre", "player-answer-genre", "genre"],
      ];
      const elements = { background };
      for (const [labelText, elementId, key] of fields) {
        const item = document.createElement("div");
        item.className = "player-answer-item";
        const label = document.createElement("dt");
        label.textContent = labelText;
        const value = document.createElement("dd");
        value.id = elementId;
        item.appendChild(label);
        item.appendChild(value);
        row.appendChild(item);
        elements[key] = value;
      }

      host.replaceChildren(row);
      this.playerAnswerElements = elements;
      return this.playerAnswerElements;
    }

    clearPlayerAnswer() {
      if (this.playerElements.answerHost !== null) {
        this.playerElements.answerHost.replaceChildren();
      }
      this.playerAnswerElements = null;
    }

    startAnswerPanel(token, song) {
      if (this.playerState === null) {
        return;
      }

      if (this.isSlotMissing(song)) {
        this.showPlayerError();
      } else if (this.playerState.current_round === 1) {
        this.playNormalAudio(song.song_id, 0, null, token, () => {});
      } else if (this.playerState.current_round === 2) {
        const playback = this.getTeaserPlayback(song);
        this.playNormalAudio(
          song.song_id,
          playback.start,
          playback.start + playback.duration,
          token,
          () => {}
        );
      }

      const answerDuration = Math.max(0, this.blindtest.answer_duration_sec || 0);
      if (this.blindtest.answer_timer_enabled) {
        this.startCountdown(answerDuration, token);
      }

      if (this.playerState.auto_enabled) {
        this.playerAutoTimeout = window.setTimeout(() => {
          if (token !== this.playerPanelToken) {
            return;
          }
          this.pushPlayerHistory();
          this.advanceAfterAnswer();
        }, answerDuration * 1000);
      }
    }

    startCountdown(durationSec, token) {
      this.playerElements.countdown.hidden = false;
      const startedAt = Date.now();
      const updateCountdown = () => {
        if (token !== this.playerPanelToken) {
          return;
        }
        const elapsed = (Date.now() - startedAt) / 1000;
        const remaining = Math.max(0, durationSec - elapsed);
        this.playerElements.countdown.textContent = formatCountdown(remaining);
      };
      updateCountdown();
      const intervalId = window.setInterval(() => {
        updateCountdown();
        if (Date.now() - startedAt >= durationSec * 1000) {
          window.clearInterval(intervalId);
          if (this.playerCountdownInterval === intervalId) {
            this.playerCountdownInterval = null;
          }
        }
      }, 100);

      if (this.playerCountdownInterval !== null) {
        window.clearInterval(this.playerCountdownInterval);
      }
      this.playerCountdownInterval = intervalId;
    }

    clearCountdown() {
      if (this.playerCountdownInterval !== null) {
        window.clearInterval(this.playerCountdownInterval);
        this.playerCountdownInterval = null;
      }
      this.playerElements.countdown.hidden = true;
      this.playerElements.countdown.textContent = "";
    }

    clearPlayerError() {
      this.playerElements.error.hidden = true;
    }

    showPlayerError() {
      this.playerElements.error.hidden = false;
      this.playerElements.error.textContent = "Schrouunntch";
    }

    stopPlayerPlayback() {
      if (this.playerPrePlayTimeout !== null) {
        window.clearTimeout(this.playerPrePlayTimeout);
        this.playerPrePlayTimeout = null;
      }
      if (this.playerAutoTimeout !== null) {
        window.clearTimeout(this.playerAutoTimeout);
        this.playerAutoTimeout = null;
      }
      this.clearCountdown();
      if (this.playerHintInterval !== null) {
        window.clearInterval(this.playerHintInterval);
        this.playerHintInterval = null;
      }
      if (this.playerAudioCleanup !== null) {
        this.playerAudioCleanup();
        this.playerAudioCleanup = null;
      }
      this.playerAudio.pause();
      if (this.playerReverseSource !== null) {
        try {
          this.playerReverseSource.onended = null;
          this.playerReverseSource.stop();
        } catch (error) {
          void error;
        } finally {
          this.playerReverseSource.disconnect();
          this.playerReverseSource = null;
        }
      }
    }

    playNormalAudio(songId, startSec, endSec, token, onComplete) {
      if (this.playerAudioCleanup !== null) {
        this.playerAudioCleanup();
        this.playerAudioCleanup = null;
      }

      const audio = this.playerAudio;
      let finished = false;
      let resolvedEnd = endSec;
      const finish = () => {
        if (finished) {
          return;
        }
        finished = true;
        cleanup();
        if (token === this.playerPanelToken) {
          onComplete();
        }
      };
      const handleError = () => {
        cleanup();
        if (token === this.playerPanelToken) {
          this.showPlayerError();
        }
      };
      const handleLoadedMetadata = () => {
        if (token !== this.playerPanelToken) {
          cleanup();
          return;
        }
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        const safeStart = clamp(startSec || 0, 0, duration || 0);
        resolvedEnd =
          Number.isFinite(endSec) && duration > 0 ? clamp(endSec, safeStart, duration) : endSec;
        audio.currentTime = safeStart;
        audio.play().catch(handleError);
        if (Number.isFinite(resolvedEnd) && resolvedEnd <= safeStart + 0.01) {
          audio.pause();
          finish();
        }
      };
      const handleTimeUpdate = () => {
        if (Number.isFinite(resolvedEnd) && audio.currentTime >= resolvedEnd - 0.05) {
          audio.pause();
          finish();
        }
      };
      const cleanup = () => {
        audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
        audio.removeEventListener("timeupdate", handleTimeUpdate);
        audio.removeEventListener("ended", finish);
        audio.removeEventListener("error", handleError);
      };

      this.playerAudioCleanup = cleanup;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audio.addEventListener("loadedmetadata", handleLoadedMetadata);
      audio.addEventListener("timeupdate", handleTimeUpdate);
      audio.addEventListener("ended", finish);
      audio.addEventListener("error", handleError);
      audio.src = `/api/audio/${songId}`;
      audio.load();
    }

    async getPlayerAudioContext() {
      if (this.playerAudioContext === null) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
          throw new Error("AudioContext unavailable");
        }
        this.playerAudioContext = new AudioContextClass();
      }
      if (this.playerAudioContext.state === "suspended") {
        await this.playerAudioContext.resume();
      }
      return this.playerAudioContext;
    }

    async playReverseSegment(songId, startSec, durationSec, token, onComplete) {
      try {
        const response = await fetch(`/api/audio/${songId}`);
        if (!response.ok) {
          throw new Error("Audio unavailable");
        }
        const audioContext = await this.getPlayerAudioContext();
        const arrayBuffer = await response.arrayBuffer();
        const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
        if (token !== this.playerPanelToken) {
          return;
        }

        const sampleRate = decoded.sampleRate;
        const startFrame = Math.max(0, Math.floor(startSec * sampleRate));
        const endFrame = Math.min(
          decoded.length,
          Math.max(startFrame + 1, Math.floor((startSec + durationSec) * sampleRate))
        );
        const frameCount = Math.max(1, endFrame - startFrame);
        const buffer = audioContext.createBuffer(decoded.numberOfChannels, frameCount, sampleRate);
        for (let channelIndex = 0; channelIndex < decoded.numberOfChannels; channelIndex += 1) {
          const sourceData = decoded.getChannelData(channelIndex);
          const targetData = buffer.getChannelData(channelIndex);
          for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
            targetData[frameIndex] = sourceData[endFrame - 1 - frameIndex];
          }
        }

        const source = audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContext.destination);
        source.onended = () => {
          if (this.playerReverseSource === source) {
            this.playerReverseSource = null;
          }
          if (token === this.playerPanelToken) {
            onComplete();
          }
        };
        this.playerReverseSource = source;
        source.start();
      } catch (error) {
        if (token === this.playerPanelToken) {
          this.showPlayerError();
        }
      }
    }

    createCoverThumb(song) {
      const cover = document.createElement("div");
      cover.className = "cover-thumb";
      const text = normalizeText(song && song.title) || "Song";
      cover.textContent = text.slice(0, 1).toUpperCase();
      return cover;
    }

    escapeHtml(value) {
      return `${value || ""}`
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const localHosts = ["localhost", "127.0.0.1", "[::1]"];
    if (!localHosts.includes(window.location.hostname)) {
      const notice = document.createElement("p");
      notice.setAttribute("role", "alert");
      notice.textContent = "BLIND UP fonctionne uniquement sur cet ordinateur. Ouvre l’application installée en local.";
      document.querySelector("main").replaceChildren(notice);
      return;
    }

    const app = new BlindUpApp();
    try {
      await app.init();
    } catch (error) {
      if (app.page === "editor" && app.elements.error !== null) {
        app.showAudioError();
      } else {
        console.error(error);
      }
    }
    window.blindUpReady = true;
  });
})();
