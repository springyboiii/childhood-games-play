// Moves a player's saves from the old address (springyboiii.github.io) to thegamestin.com,
// because browsers keep saves per address (D59). Used by the old site's forwarding page
// (site/old/) and by moved.html here. The saves travel in the link's #fragment, which
// browsers never send to a server.
//
// A link could be made by anyone, so the receiving side: takes saves only when the browser
// says the visitor came from the old address; never touches a browser that already has
// saves here; and accepts only known save files, without Godot's object syntax (a .cfg can
// otherwise carry a script).
(function (root) {
	'use strict';
	const OLD_ORIGIN = 'https://springyboiii.github.io';
	const FOLDER = '/userfs/godot/app_userdata/Childhood Games';
	const MAX_CHARS = 400000;
	const FILE = /^(?:[a-z0-9_]+\.cfg|skill\/[a-z0-9_]+\.json)$/;
	const OBJECTS = /(?:Object|Resource)/;

	function safeFile(name, text) {
		if (typeof name !== 'string' || typeof text !== 'string' || !FILE.test(name)) return false;
		return !(name.endsWith('.cfg') && OBJECTS.test(text));
	}

	// Only a path on this site: "/g/ludo/?room=ABCDE". Anything else becomes "/".
	function safeNext(next, origin) {
		try {
			const u = new URL(String(next || '/'), origin);
			if (u.origin !== origin || u.pathname === '/moved.html') return '/';
			return u.pathname + u.search;
		} catch (e) {
			return '/';
		}
	}

	function trustedReferrer(referrer, origin) {
		let from = '';
		try { from = new URL(referrer).origin; } catch (e) { return false; }
		const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
		return from === OLD_ORIGIN || (local.test(origin) && local.test(from));
	}

	async function pipe(bytes, stream) {
		return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
	}

	async function encode(files) {
		let bytes = new TextEncoder().encode(JSON.stringify(files));
		let mark = 'j.';
		if (typeof CompressionStream === 'function') {
			bytes = await pipe(bytes, new CompressionStream('gzip'));
			mark = 'z.';
		}
		let s = '';
		for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
		return mark + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}

	// Returns only the files that pass safeFile().
	async function decode(text) {
		if (text.length > MAX_CHARS) return {};
		const raw = atob(text.slice(2).replace(/-/g, '+').replace(/_/g, '/'));
		let bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
		if (text.startsWith('z.')) bytes = await pipe(bytes, new DecompressionStream('gzip'));
		const all = JSON.parse(new TextDecoder().decode(bytes));
		const out = {};
		for (const name of Object.keys(all || {})) if (safeFile(name, all[name])) out[name] = all[name];
		return out;
	}

	// Godot's save database, exactly as its engine creates it (Emscripten IDBFS, version 21).
	function openDb() {
		return new Promise((resolve, reject) => {
			const req = indexedDB.open('/userfs', 21);
			req.onupgradeneeded = () => {
				const store = req.result.objectStoreNames.contains('FILE_DATA')
					? req.transaction.objectStore('FILE_DATA') : req.result.createObjectStore('FILE_DATA');
				if (!store.indexNames.contains('timestamp')) store.createIndex('timestamp', 'timestamp', { unique: false });
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
			req.onblocked = () => reject(new Error('saves are busy'));
		});
	}

	function finished(tx) {
		return new Promise((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = tx.onabort = () => reject(tx.error);
		});
	}

	async function readSaves() {
		const db = await openDb();
		try {
			const files = {};
			const tx = db.transaction('FILE_DATA', 'readonly');
			const done = finished(tx);
			const range = IDBKeyRange.bound(FOLDER + '/', FOLDER + '0', false, true);
			tx.objectStore('FILE_DATA').openCursor(range).onsuccess = (e) => {
				const cur = e.target.result;
				if (!cur) return;
				const name = String(cur.key).slice(FOLDER.length + 1);
				if (cur.value && cur.value.contents && FILE.test(name)) {
					const text = new TextDecoder().decode(cur.value.contents);
					if (safeFile(name, text)) files[name] = text;
				}
				cur.continue();
			};
			await done;
			return files;
		} finally {
			db.close();
		}
	}

	// Writes nothing (and returns false) if this browser already has saves here.
	async function writeSaves(files) {
		const names = Object.keys(files);
		if (names.length === 0 || Object.keys(await readSaves()).length > 0) return false;
		const db = await openDb();
		try {
			const tx = db.transaction('FILE_DATA', 'readwrite');
			const done = finished(tx);
			const store = tx.objectStore('FILE_DATA');
			const now = new Date();
			const folders = ['/userfs/godot', '/userfs/godot/app_userdata', FOLDER];
			if (names.some((n) => n.startsWith('skill/'))) folders.push(FOLDER + '/skill');
			for (const f of folders) store.put({ timestamp: now, mode: 0o40777 }, f);
			for (const n of names) {
				store.put({ timestamp: now, mode: 0o100666, contents: new TextEncoder().encode(files[n]) }, FOLDER + '/' + n);
			}
			await done;
			return true;
		} finally {
			db.close();
		}
	}

	root.SaveMove = { MAX_CHARS, safeFile, safeNext, trustedReferrer, encode, decode, readSaves, writeSaves };
}(typeof window === 'undefined' ? globalThis : window));
