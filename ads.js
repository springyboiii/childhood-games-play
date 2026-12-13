// Childhood Games ad layer: the CGAds shim between the page and Google's ad tags.
// Design and rules: docs/research/ui/ads.md ("How to turn ads on" is at the top).
// Godot talks only to window.CGAds (game/ui/ads.gd); every callback carries one string.
//
// ====================== AD SETTINGS: the one place to turn ads on ======================
const CG_ADS = {
	// AdSense publisher id, e.g. 'ca-pub-1234567890123456'. EMPTY = ADS OFF: no ad script,
	// no consent message, no network call to any ad host, banner bands stay 0 px high.
	client: '',
	// Google's test ads ("data-adbreak-test") and a small "Test ads" ribbon. Set to false
	// only on the live domain, after AdSense approval. Never click your own live ads.
	test: true,
	// AdSense display ad-unit ids (data-ad-slot) for the banner bands. Empty = that band stays 0.
	units: { top: '', bottom: '', side: '' },
	// Google's own interstitial pacing hint; game/ui/ads.gd enforces our stricter caps too.
	frequencyHint: '180s',
	// "Why ads?" link under each banner.
	whyUrl: 'privacy.html#ads',
};
// ========================================================================================

(function () {
	'use strict';
	const configured = typeof CG_ADS.client === 'string' && CG_ADS.client !== '';
	const SIDE_MIN_W = 1100;
	const SIDE_MIN_H = 600;
	let started = false;
	let failed = false;
	let busy = false;
	let showReward = null;
	let layoutCb = null;
	const want = { top: false, bottom: false, side: false };
	const units = {};

	function slotEl(slot) {
		return document.getElementById('slot-' + slot);
	}

	// The canvas follows its grid cell (Godot canvasResizePolicy 0 reads canvas.width/height
	// every frame). Only used when ads are on; otherwise the engine sizes it to the window.
	function fitCanvas() {
		const canvas = document.getElementById('canvas');
		if (!canvas) {
			return;
		}
		const r = canvas.getBoundingClientRect();
		const dpr = window.devicePixelRatio || 1;
		const w = Math.max(1, Math.floor(r.width * dpr));
		const h = Math.max(1, Math.floor(r.height * dpr));
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
	}

	function reportLayout() {
		if (!layoutCb) {
			return;
		}
		const px = (s) => Math.round(slotEl(s) ? slotEl(s).getBoundingClientRect()[s === 'side' ? 'width' : 'height'] : 0);
		layoutCb(px('top') + ',' + px('bottom') + ',' + px('side'));
	}

	function wide() {
		return window.innerWidth >= SIDE_MIN_W && window.innerHeight >= SIDE_MIN_H;
	}

	// On wide desktop screens a "bottom" request uses the right rail when a side unit exists.
	function resolve(slot) {
		if (slot === 'bottom' && wide() && CG_ADS.units.side) {
			return 'side';
		}
		return slot;
	}

	function fillUnit(slot) {
		if (units[slot] || failed) {
			return;
		}
		const el = slotEl(slot);
		const ins = document.createElement('ins');
		ins.className = 'adsbygoogle';
		ins.style.display = 'inline-block';
		if (slot === 'side') {
			ins.style.width = '300px';
			ins.style.height = '250px';
		} else {
			ins.style.width = '100%';
			ins.style.height = '100%';
		}
		ins.setAttribute('data-ad-client', CG_ADS.client);
		ins.setAttribute('data-ad-slot', CG_ADS.units[slot]);
		if (CG_ADS.test) {
			ins.setAttribute('data-adtest', 'on');
		}
		el.appendChild(ins);
		const why = document.createElement('a');
		why.className = 'ad-why';
		why.href = CG_ADS.whyUrl;
		why.target = '_blank';
		why.rel = 'noopener';
		why.textContent = 'Why ads?';
		el.appendChild(why);
		// Shown only once Google says it filled; an empty or blocked unit stays invisible
		// (the band keeps its height while the screen is up, so nothing jumps).
		new MutationObserver(() => {
			el.classList.toggle('filled', ins.getAttribute('data-ad-status') === 'filled');
		}).observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
		units[slot] = ins;
		(window.adsbygoogle = window.adsbygoogle || []).push({});
	}

	function applyBanners() {
		const active = { top: false, bottom: false, side: false };
		for (const slot of Object.keys(want)) {
			if (want[slot]) {
				const real = resolve(slot);
				if (CG_ADS.units[real]) {
					active[real] = true;
				}
			}
		}
		for (const slot of Object.keys(active)) {
			const el = slotEl(slot);
			if (!el) {
				continue;
			}
			const on = active[slot] && started && !failed;
			el.classList.toggle('reserved', on);
			if (on) {
				fillUnit(slot);
			}
		}
		requestAnimationFrame(() => { fitCanvas(); reportLayout(); });
	}

	function adBreak(o) {
		(window.adsbygoogle = window.adsbygoogle || []).push(o);
	}

	// Finishes on the next tick so the caller always sees exactly one "done:" after it returns.
	function doneSoon(onEvent, status) {
		setTimeout(() => onEvent('done:' + status), 0);
	}

	window.CGAds = {
		configured: configured,
		enabled: false,

		// Called by the shell before the engine starts. No-op while ads are off.
		prepare(godotConfig) {
			if (!configured) {
				return;
			}
			document.body.classList.add('ads-on');
			godotConfig.canvasResizePolicy = 0;
			fitCanvas();
			if (window.ResizeObserver) {
				new ResizeObserver(() => { fitCanvas(); reportLayout(); }).observe(document.getElementById('canvas'));
			}
			window.addEventListener('resize', () => { applyBanners(); });
		},

		// Called by the shell once the game is on screen: loads the ad tag (and with it
		// Google's consent message in the EEA/UK/CH). Offline (installed app): nothing.
		start() {
			if (!configured || started || !navigator.onLine) {
				return;
			}
			started = true;
			window.adsbygoogle = window.adsbygoogle || [];
			// Every request non-personalised (research 18: child treatment site-wide, set in
			// AdSense too).
			window.adsbygoogle.requestNonPersonalizedAds = 1;
			const s = document.createElement('script');
			s.async = true;
			s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(CG_ADS.client);
			s.crossOrigin = 'anonymous';
			s.setAttribute('data-ad-client', CG_ADS.client);
			s.setAttribute('data-ad-frequency-hint', CG_ADS.frequencyHint);
			if (CG_ADS.test) {
				s.setAttribute('data-adbreak-test', 'on');
				const ribbon = document.createElement('div');
				ribbon.id = 'ad-test';
				ribbon.textContent = 'Test ads';
				document.body.appendChild(ribbon);
			}
			// Ad blocker or no network: stay silent, breaks finish at once, bands collapse.
			s.onerror = () => { failed = true; window.CGAds.enabled = false; applyBanners(); };
			s.onload = () => { window.CGAds.enabled = !failed; };
			document.head.appendChild(s);
			adBreak({ preloadAdBreaks: 'on', sound: 'on' });  // adConfig
			applyBanners();
		},

		// type: "next" | "browse"; onEvent("pause" | "resume" | "done:<breakStatus>").
		breakAd(type, name, onEvent) {
			if (!this.enabled || busy) {
				doneSoon(onEvent, busy ? 'other' : 'notReady');
				return;
			}
			busy = true;
			adBreak({
				type: type,
				name: name,
				beforeAd: () => onEvent('pause'),
				afterAd: () => onEvent('resume'),
				adBreakDone: (info) => {
					busy = false;
					onEvent('done:' + ((info && info.breakStatus) || 'other'));
				},
			});
		},

		// onEvent("ready" | "viewed" | "dismissed" | "done:<breakStatus>"); show with showReward().
		rewardAd(name, onEvent) {
			if (!this.enabled || busy) {
				doneSoon(onEvent, busy ? 'other' : 'notReady');
				return;
			}
			busy = true;
			showReward = null;
			adBreak({
				type: 'reward',
				name: name,
				beforeAd: () => onEvent('pause'),
				afterAd: () => onEvent('resume'),
				beforeReward: (show) => { showReward = show; onEvent('ready'); },
				adViewed: () => onEvent('viewed'),
				adDismissed: () => onEvent('dismissed'),
				adBreakDone: (info) => {
					busy = false;
					showReward = null;
					onEvent('done:' + ((info && info.breakStatus) || 'other'));
				},
			});
		},

		showReward() {
			if (showReward) {
				const show = showReward;
				showReward = null;
				show();
			}
		},

		// slot: "top" | "bottom" | "side". Reserves the band (canvas shrinks) while visible.
		banner(slot, visible) {
			if (!configured || !(slot in want)) {
				return;
			}
			want[slot] = !!visible;
			applyBanners();
		},

		// cb("<top>,<bottom>,<side>") in CSS px whenever the bands change.
		onLayout(cb) {
			layoutCb = cb;
			reportLayout();
		},

		// Reopens Google's consent message (EEA/UK/CH), when it is loaded.
		privacyChoices() {
			if (!started || failed) {
				return;
			}
			window.googlefc = window.googlefc || {};
			window.googlefc.callbackQueue = window.googlefc.callbackQueue || [];
			window.googlefc.callbackQueue.push(() => {
				if (typeof window.googlefc.showRevocationMessage === 'function') {
					window.googlefc.showRevocationMessage();
				}
			});
		},
	};
}());
