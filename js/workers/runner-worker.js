"use strict";
// Runner worker: executes a compiled wasm32-wasip1 binary with a small WASI runtime.
// Runs off the main thread so an infinite loop can be stopped by terminating this worker.
class NeedInput extends Error {}
class WasiExit extends Error { constructor(code) { super("exit " + code); this.code = code; } }

self.onmessage = async (e) => {
    const { wasm, interactive, stdinText, files: inFiles } = e.data;
    const enc = new TextEncoder();
    const decOut = new TextDecoder();
    const decErr = new TextDecoder();
    const decEcho = new TextDecoder();
    const stdinBuf = enc.encode(interactive ? interactive.lines.map((l) => l + "\n").join("") : (stdinText || ""));
    let stdinPos = 0;
    let memory = null;
    const out = (stream, text) => { if (text) self.postMessage({ type: "out", stream, text }); };
    const warned = new Set();
    // Tiny in-memory file system so programs can use ifstream("in.txt") / ofstream("out.txt")
    const vfs = new Map();
    for (const [n, t] of Object.entries(inFiles || {})) { const d = enc.encode(t); vfs.set(n, { data: d, len: d.length }); }
    const fds = new Map();
    let nextFd = 4;
    const decPath = new TextDecoder();
    const collectFiles = () => {
        const o = {};
        for (const [n, f] of vfs) if (f.written) o[n] = new TextDecoder().decode(f.data.subarray(0, f.len));
        return o;
    };

    const impl = {
        args_sizes_get(argcPtr, bufSizePtr) {
            const v = new DataView(memory.buffer);
            v.setUint32(argcPtr, 1, true);
            v.setUint32(bufSizePtr, 10, true);
            return 0;
        },
        args_get(argvPtr, argvBufPtr) {
            const v = new DataView(memory.buffer);
            v.setUint32(argvPtr, argvBufPtr, true);
            new Uint8Array(memory.buffer).set(enc.encode("main.wasm\0"), argvBufPtr);
            return 0;
        },
        environ_sizes_get(cntPtr, szPtr) {
            const v = new DataView(memory.buffer);
            v.setUint32(cntPtr, 0, true);
            v.setUint32(szPtr, 0, true);
            return 0;
        },
        environ_get() { return 0; },
        fd_prestat_get(fd, ptr) {
            if (fd !== 3) return 8;
            const v = new DataView(memory.buffer);
            v.setUint8(ptr, 0);
            v.setUint32(ptr + 4, 1, true);
            return 0;
        },
        fd_prestat_dir_name(fd, ptr, len) {
            if (fd !== 3 || len < 1) return 8;
            new Uint8Array(memory.buffer)[ptr] = 47;
            return 0;
        },
        fd_fdstat_get(fd, ptr) {
            if (fd > 3 && !fds.has(fd)) return 8;
            const v = new DataView(memory.buffer);
            v.setUint8(ptr, fd === 3 ? 3 : fd > 3 ? 4 : 2);
            v.setUint16(ptr + 2, 0, true);
            v.setBigUint64(ptr + 8, 0xFFFFFFFFFFFFFFFFn, true);
            v.setBigUint64(ptr + 16, 0xFFFFFFFFFFFFFFFFn, true);
            return 0;
        },
        fd_fdstat_set_flags() { return 0; },
        fd_seek(fd, off, whence, ptr) {
            const e = fds.get(fd);
            if (!e) return 70;
            const base = whence === 0 ? 0 : whence === 1 ? e.pos : e.f.len;
            const np = base + Number(off);
            if (np < 0) return 28;
            e.pos = np;
            new DataView(memory.buffer).setBigUint64(ptr, BigInt(np), true);
            return 0;
        },
        fd_tell(fd, ptr) {
            const e = fds.get(fd);
            if (!e) return 70;
            new DataView(memory.buffer).setBigUint64(ptr, BigInt(e.pos), true);
            return 0;
        },
        fd_close(fd) { fds.delete(fd); return 0; },
        fd_sync() { return 0; },
        fd_datasync() { return 0; },
        fd_filestat_get(fd, ptr) {
            const e = fds.get(fd);
            if (!e && fd > 3) return 8;
            const v = new DataView(memory.buffer);
            for (let i = 0; i < 64; i += 8) v.setBigUint64(ptr + i, 0n, true);
            v.setUint8(ptr + 16, e ? 4 : fd === 3 ? 3 : 2);
            v.setBigUint64(ptr + 24, 1n, true);
            v.setBigUint64(ptr + 32, BigInt(e ? e.f.len : 0), true);
            return 0;
        },
        fd_read(fd, iovsPtr, iovsLen, nreadPtr) {
            if (fd !== 0) {
                const e = fds.get(fd);
                if (!e) return 8;
                const v2 = new DataView(memory.buffer);
                const u82 = new Uint8Array(memory.buffer);
                let tot = 0;
                for (let i = 0; i < iovsLen; i++) {
                    const ptr = v2.getUint32(iovsPtr + i * 8, true);
                    const len = v2.getUint32(iovsPtr + i * 8 + 4, true);
                    const rem = e.f.len - e.pos;
                    if (rem <= 0) break;
                    const n = Math.min(len, rem);
                    u82.set(e.f.data.subarray(e.pos, e.pos + n), ptr);
                    e.pos += n;
                    tot += n;
                }
                v2.setUint32(nreadPtr, tot, true);
                return 0;
            }
            const v = new DataView(memory.buffer);
            const u8 = new Uint8Array(memory.buffer);
            if (interactive) {
                // Terminal-like: one line per read; when nothing is buffered, ask the user (pause the run)
                if (stdinPos >= stdinBuf.length) {
                    if (!interactive.eof) throw new NeedInput();
                    v.setUint32(nreadPtr, 0, true);
                    return 0;
                }
                const bufPtr = iovsLen > 0 ? v.getUint32(iovsPtr, true) : 0;
                const bufLen = iovsLen > 0 ? v.getUint32(iovsPtr + 4, true) : 0;
                const nl = stdinBuf.indexOf(10, stdinPos);
                const end = Math.min(nl < 0 ? stdinBuf.length : nl + 1, stdinPos + bufLen);
                const chunk = stdinBuf.subarray(stdinPos, end);
                u8.set(chunk, bufPtr);
                stdinPos = end;
                v.setUint32(nreadPtr, chunk.length, true);
                out("stdout", decEcho.decode(chunk, { stream: true })); // echo what was typed, like a terminal
                return 0;
            }
            let total = 0;
            for (let i = 0; i < iovsLen; i++) {
                const ptr = v.getUint32(iovsPtr + i * 8, true);
                const len = v.getUint32(iovsPtr + i * 8 + 4, true);
                const rem = stdinBuf.length - stdinPos;
                if (rem <= 0) break;
                const n = Math.min(len, rem);
                u8.set(stdinBuf.subarray(stdinPos, stdinPos + n), ptr);
                stdinPos += n;
                total += n;
            }
            v.setUint32(nreadPtr, total, true);
            return 0;
        },
        fd_write(fd, iovsPtr, iovsLen, nwrittenPtr) {
            if (fd !== 1 && fd !== 2) {
                const e = fds.get(fd);
                if (!e) return 8;
                const v2 = new DataView(memory.buffer);
                const u82 = new Uint8Array(memory.buffer);
                if (e.append) e.pos = e.f.len;
                let tot = 0;
                for (let i = 0; i < iovsLen; i++) {
                    const ptr = v2.getUint32(iovsPtr + i * 8, true);
                    const len = v2.getUint32(iovsPtr + i * 8 + 4, true);
                    const need = e.pos + len;
                    if (need > e.f.data.length) { const nd = new Uint8Array(Math.max(need, e.f.data.length * 2, 64)); nd.set(e.f.data.subarray(0, e.f.len)); e.f.data = nd; }
                    e.f.data.set(u82.subarray(ptr, ptr + len), e.pos);
                    e.pos += len;
                    if (e.pos > e.f.len) e.f.len = e.pos;
                    tot += len;
                }
                e.f.written = true;
                v2.setUint32(nwrittenPtr, tot, true);
                return 0;
            }
            const v = new DataView(memory.buffer);
            const u8 = new Uint8Array(memory.buffer);
            let total = 0;
            const chunks = [];
            for (let i = 0; i < iovsLen; i++) {
                const ptr = v.getUint32(iovsPtr + i * 8, true);
                const len = v.getUint32(iovsPtr + i * 8 + 4, true);
                if (len > 0) { chunks.push(u8.slice(ptr, ptr + len)); total += len; }
            }
            v.setUint32(nwrittenPtr, total, true);
            if (total > 0) {
                const merged = new Uint8Array(total);
                let off = 0;
                for (const c of chunks) { merged.set(c, off); off += c.length; }
                if (fd === 1) out("stdout", decOut.decode(merged, { stream: true }));
                else out("stderr", decErr.decode(merged, { stream: true }));
            }
            return 0;
        },
        clock_time_get(id, prec, ptr) {
            const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.floor(performance.now() * 1e6));
            new DataView(memory.buffer).setBigUint64(ptr, ns, true);
            return 0;
        },
        clock_res_get(id, ptr) {
            new DataView(memory.buffer).setBigUint64(ptr, 1000n, true);
            return 0;
        },
        random_get(ptr, len) {
            const view = new Uint8Array(memory.buffer, ptr, len);
            for (let i = 0; i < len; i += 65536) crypto.getRandomValues(view.subarray(i, Math.min(len, i + 65536)));
            return 0;
        },
        sched_yield() { return 0; },
        poll_oneoff() { return 52; },
        path_open(dirfd, dirflags, pathPtr, pathLen, oflags, rightsBase, rightsInh, fdflags, fdPtr) {
            if (dirfd !== 3) return 8;
            const name = decPath.decode(new Uint8Array(memory.buffer, pathPtr, pathLen)).replace(/^(\.\/|\/)+/, "");
            if (oflags & 2) return 54;
            let f = vfs.get(name);
            const creat = (oflags & 1) !== 0;
            if (!f) {
                if (!creat) return 44;
                f = { data: new Uint8Array(64), len: 0, written: true };
                vfs.set(name, f);
            } else if (oflags & 8) { f.len = 0; f.written = true; }
            const fd = nextFd++;
            fds.set(fd, { f, pos: 0, append: (fdflags & 1) !== 0 });
            new DataView(memory.buffer).setUint32(fdPtr, fd, true);
            return 0;
        },
        proc_exit(code) { throw new WasiExit(code >>> 0); }
    };

    try {
        const module = await WebAssembly.compile(wasm);
        const wasi = {};
        for (const imp of WebAssembly.Module.imports(module)) {
            if (imp.module !== "wasi_snapshot_preview1" || imp.kind !== "function") {
                throw new Error("Program needs an unsupported import: " + imp.module + "." + imp.name);
            }
            wasi[imp.name] = impl[imp.name] || (() => {
                if (!warned.has(imp.name)) {
                    warned.add(imp.name);
                    out("stderr", "[runtime] the program called an unsupported system function: " + imp.name + "\n");
                }
                return 52;
            });
        }
        const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi });
        memory = instance.exports.memory;
        self.postMessage({ type: "started" });
        let exitCode = 0;
        try {
            if (typeof instance.exports._start === "function") instance.exports._start();
            else if (typeof instance.exports.main === "function") exitCode = instance.exports.main() || 0;
            else throw new Error("No _start or main export in the program");
        } catch (err) {
            if (err instanceof WasiExit) exitCode = err.code;
            else throw err;
        }
        self.postMessage({ type: "done", exitCode, files: collectFiles() });
    } catch (err) {
        if (err instanceof NeedInput) self.postMessage({ type: "done", needInput: true });
        else self.postMessage({ type: "done", trap: String((err && err.message) || err), files: collectFiles() });
    }
};
    
