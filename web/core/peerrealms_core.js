/* @ts-self-types="./peerrealms_core.d.ts" */

/**
 * One player's side: moves them at once and corrects itself when the host disagrees.
 */
export class Client {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_client_free(ptr, 0);
    }
    /**
     * Returns the cleaned object as JSON, or "" when it was refused.
     * @param {string} json
     * @returns {string}
     */
    add(json) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.client_add(this.__wbg_ptr, ptr0, len0);
            deferred2_0 = ret[0];
            deferred2_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * [slot, seat, heading, speed, pitch, roll] while in a car, otherwise empty. Its nose points up by the pitch, and its
     * right side is higher than the left one by the roll.
     * @returns {Float32Array}
     */
    car() {
        const ret = wasm.client_car(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * True when you are close enough to a car to get in.
     * @returns {boolean}
     */
    car_near() {
        const ret = wasm.client_car_near(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * The slots of all cars that you can get into from here, nearest first. Empty while you are in one.
     * @returns {Uint16Array}
     */
    cars_near() {
        const ret = wasm.client_cars_near(this.__wbg_ptr);
        var v1 = getArrayU16FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 2, 2);
        return v1;
    }
    /**
     * The parts of the city that never move, as a JSON list of objects.
     * @returns {string}
     */
    city() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.client_city(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * How often the host put us somewhere else than predicted.
     * @returns {number}
     */
    corrections() {
        const ret = wasm.client_corrections(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Starts gesture 0 to 5, for your own eyes. The host needs a message of its own.
     * @param {number} id
     */
    emote(id) {
        wasm.client_emote(this.__wbg_ptr, id);
    }
    /**
     * Ends it. The host does the same when it hears of a shot.
     */
    end_emote() {
        wasm.client_end_emote(this.__wbg_ptr);
    }
    /**
     * Height of the ground at one place.
     * @param {number} x
     * @param {number} z
     * @returns {number}
     */
    height_at(x, z) {
        const ret = wasm.client_height_at(this.__wbg_ptr, x, z);
        return ret;
    }
    /**
     * Heights of the ground, row by row along x, as many rows as columns.
     * @returns {Float32Array}
     */
    heights() {
        const ret = wasm.client_heights(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Starts from the realm in the host's welcome message. Throws when it cannot be read.
     * @param {string} manifest_json
     */
    constructor(manifest_json) {
        const ptr0 = passStringToWasm0(manifest_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.client_new(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        ClientFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Takes in a packet from the host. False when it was late, repeated or broken.
     * @param {Uint8Array | number[]} bytes
     * @param {number} now_ms
     * @returns {boolean}
     */
    on_snapshot(bytes, now_ms) {
        const val2 = +now_ms;
        const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.client_on_snapshot(this.__wbg_ptr, ptr0, len0, val2);
        return ret !== 0;
    }
    /**
     * Looks from a point in a direction: [distance, nx, ny, nz] of the first solid thing, or empty.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} max
     * @returns {Float32Array}
     */
    ray(x, y, z, dx, dy, dz, max) {
        const ret = wasm.client_ray(this.__wbg_ptr, x, y, z, dx, dy, dz, max);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * The realm as JSON, cleaned: every value in it is safe to use.
     * @returns {string}
     */
    realm() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.client_realm(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Something was taken away.
     * @param {string} id
     */
    remove(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.client_remove(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Seconds on the host's clock for what is on screen now.
     * @param {number} now_ms
     * @returns {number}
     */
    seconds(now_ms) {
        const ret = wasm.client_seconds(this.__wbg_ptr, now_ms);
        return ret;
    }
    /**
     * How you stand after the latest step, as bits: 1 on something, 2 ducked, 4 ducked only because
     * there is no room to get up, 8 swimming, 16 just put here and still holding what you held before.
     * @returns {number}
     */
    stance() {
        const ret = wasm.client_stance(this.__wbg_ptr);
        return ret;
    }
    /**
     * One 60th of a second. `x` and `z` go from -1 to 1, `yaw` is in radians, buttons: 1 jump,
     * 2 run, 4 duck. Only a host whose welcome message has "duck" in `can` knows the last one.
     * Returns the packet for the host, empty until the first snapshot has arrived.
     * @param {number} x
     * @param {number} z
     * @param {number} yaw
     * @param {number} buttons
     * @returns {Uint8Array}
     */
    step(x, z, yaw, buttons) {
        const ret = wasm.client_step(this.__wbg_ptr, x, z, yaw, buttons);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * What a shot hits, as JSON: [distance, nx, ny, nz, id of the thing], or "" for nothing at all. The ground has no id.
     * It goes on through the things in `past`, because you have taken or opened them.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @param {number} max
     * @param {string[]} past
     * @returns {string}
     */
    strike(x, y, z, dx, dy, dz, max, past) {
        let deferred9_0;
        let deferred9_1;
        try {
            const val2 = +x;
            const val3 = +y;
            const val4 = +z;
            const val5 = +dx;
            const val6 = +dy;
            const val7 = +dz;
            const val8 = +max;
            const ptr0 = passArrayJsValueToWasm0(past, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.client_strike(this.__wbg_ptr, val2, val3, val4, val5, val6, val7, val8, ptr0, len0);
            deferred9_0 = ret[0];
            deferred9_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred9_0, deferred9_1, 1);
        }
    }
    /**
     * What to draw now: [here, x, y, z, animation, players, then for each: id, x, y, z, yaw, animation,
     * things, then for each: slot, x, y, z, qx, qy, qz, qw]. `alpha` from 0 to 1 says how far we are
     * between the last step and the next.
     * @param {number} now_ms
     * @param {number} alpha
     * @returns {Float32Array}
     */
    view(now_ms, alpha) {
        const ret = wasm.client_view(this.__wbg_ptr, now_ms, alpha);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
}
if (Symbol.dispose) Client.prototype[Symbol.dispose] = Client.prototype.free;

/**
 * Runs a realm: call `step` sixty times a second, then deliver what `drain` and `snapshot` give.
 */
export class Host {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HostFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_host_free(ptr, 0);
    }
    /**
     * Alternating [recipient id or "0" for everyone, message JSON].
     * @returns {string[]}
     */
    drain() {
        const ret = wasm.host_drain(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Lets somebody in: a player id, or 0 when the realm is full.
     * @param {string} key
     * @param {string} name
     * @param {string} color
     * @param {string} look
     * @param {boolean} admin
     * @returns {number}
     */
    join(key, name, color, look, admin) {
        const val5 = +admin;
        let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3;
        try {
            ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
            ptr2 = passStringToWasm0(color, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len2 = WASM_VECTOR_LEN;
            ptr3 = passStringToWasm0(look, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len3 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr3) { wasm.__wbindgen_free(ptr3, len3 * 1, 1); }
            if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.host_join(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, val5);
        return ret;
    }
    /**
     * Somebody's connection has ended.
     * @param {number} id
     */
    leave(id) {
        wasm.host_leave(this.__wbg_ptr, id);
    }
    /**
     * Opens a realm file. Throws when it cannot be read.
     * @param {string} manifest_json
     */
    constructor(manifest_json) {
        const ptr0 = passStringToWasm0(manifest_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.host_new(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        HostFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * A packet from a player's `Client.step`.
     * @param {number} id
     * @param {Uint8Array | number[]} bytes
     */
    on_input(id, bytes) {
        const val2 = +id;
        const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.host_on_input(this.__wbg_ptr, val2, ptr0, len0);
    }
    /**
     * A message from a player: chat, building and so on.
     * @param {number} id
     * @param {string} json
     */
    on_message(id, json) {
        const val2 = +id;
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.host_on_message(this.__wbg_ptr, val2, ptr0, len0);
    }
    /**
     * The realm file with everything built since.
     * @returns {string}
     */
    save_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.host_save_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * The packet for this player's `Client.on_snapshot`.
     * @param {number} id
     * @returns {Uint8Array}
     */
    snapshot(id) {
        const ret = wasm.host_snapshot(this.__wbg_ptr, id);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * One 60th of a second. True when it is time to send everyone their snapshot.
     * @returns {boolean}
     */
    step() {
        const ret = wasm.host_step(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * True once after each change worth saving.
     * @returns {boolean}
     */
    take_dirty() {
        const ret = wasm.host_take_dirty(this.__wbg_ptr);
        return ret !== 0;
    }
}
if (Symbol.dispose) Host.prototype[Symbol.dispose] = Host.prototype.free;

/**
 * What someone driving in direction `dir` (0 north, 1 east, 2 south, 3 west) sees at
 * crossing `i`, `j`: 0 go, 1 amber, 2 stop.
 * @param {number} i
 * @param {number} j
 * @param {number} dir
 * @param {number} seconds
 * @returns {number}
 */
export function city_light(i, j, dir, seconds) {
    const ret = wasm.city_light(i, j, dir, seconds);
    return ret;
}

/**
 * Where a realm's streets run and when its lights change, as JSON:
 * {kerb, cycle, go, amber, span, streets, lane}. Without a city there are no streets.
 * The page has rules of its own for this, and a test compares them with these two.
 * @param {string} manifest_json
 * @returns {string}
 */
export function city_plan(manifest_json) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(manifest_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.city_plan(ptr0, len0);
        var ptr2 = ret[0];
        var len2 = ret[1];
        if (ret[3]) {
            ptr2 = 0; len2 = 0;
            throw takeFromExternrefTable0(ret[2]);
        }
        deferred3_0 = ptr2;
        deferred3_1 = len2;
        return getStringFromWasm0(ptr2, len2);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * The address if it names a realm, otherwise "". Web pages and scripts are never let through.
 * @param {string} s
 * @returns {string}
 */
export function clean_address(s) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(s, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.clean_address(ptr0, len0);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * Cleans a realm file somebody opens. What comes back looks like one that a host saved. Throws
 * when it isn't one.
 * @param {string} json
 * @returns {string}
 */
export function clean_realm(json) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.clean_realm(ptr0, len0);
        var ptr2 = ret[0];
        var len2 = ret[1];
        if (ret[3]) {
            ptr2 = 0; len2 = 0;
            throw takeFromExternrefTable0(ret[2]);
        }
        deferred3_0 = ptr2;
        deferred3_1 = len2;
        return getStringFromWasm0(ptr2, len2);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Words from a stranger, made safe to show, and cut after `most` characters.
 * @param {string} s
 * @param {number} most
 * @returns {string}
 */
export function clean_text(s, most) {
    let deferred3_0;
    let deferred3_1;
    try {
        const val2 = +most;
        const ptr0 = passStringToWasm0(s, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.clean_text(ptr0, len0, val2);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * From the middle of a body up to its eyes, in metres. Crouched, they are lower.
 * @param {boolean} ducked
 * @returns {number}
 */
export function eye_height(ducked) {
    const ret = wasm.eye_height(ducked);
    return ret;
}

/**
 * Farther than this no shot goes, in metres.
 * @returns {number}
 */
export function shot_range() {
    const ret = wasm.shot_range();
    return ret;
}

/**
 * How far a person's middle, which is the place that everything here gives, is above what they stand on.
 * @returns {number}
 */
export function stand_height() {
    const ret = wasm.stand_height();
    return ret;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_208446807d0d1e30: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg___wbindgen_string_get_7ce8eee7fd327545: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'string' ? obj : undefined;
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./peerrealms_core_bg.js": import0,
    };
}

const ClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_client_free(ptr, 1));
const HostFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_host_free(ptr, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(wasm.__wbindgen_externrefs.get(mem.getUint32(i, true)));
    }
    wasm.__externref_drop_slice(ptr, len);
    return result;
}

function getArrayU16FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint16ArrayMemory0().subarray(ptr / 2, ptr / 2 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint16ArrayMemory0 = null;
function getUint16ArrayMemory0() {
    if (cachedUint16ArrayMemory0 === null || cachedUint16ArrayMemory0.byteLength === 0) {
        cachedUint16ArrayMemory0 = new Uint16Array(wasm.memory.buffer);
    }
    return cachedUint16ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    for (let i = 0; i < array.length; i++) {
        const add = addToExternrefTable0(array[i]);
        getDataViewMemory0().setUint32(ptr + 4 * i, add, true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedUint16ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('peerrealms_core_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
