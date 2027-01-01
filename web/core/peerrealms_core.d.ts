/* tslint:disable */
/* eslint-disable */

/**
 * One player's side: moves them at once and corrects itself when the host disagrees.
 */
export class Client {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns the cleaned object as JSON, or "" when it was refused.
     */
    add(json: string): string;
    /**
     * [slot, seat, heading, speed, pitch, roll] while in a car, otherwise empty. Its nose points up by the pitch, and its
     * right side is higher than the left one by the roll.
     */
    car(): Float32Array;
    /**
     * True when you are close enough to a car to get in.
     */
    car_near(): boolean;
    /**
     * The slots of all cars that you can get into from here, nearest first. Empty while you are in one.
     */
    cars_near(): Uint16Array;
    /**
     * The parts of the city that never move, as a JSON list of objects.
     */
    city(): string;
    /**
     * How often the host put us somewhere else than predicted.
     */
    corrections(): number;
    /**
     * Starts gesture 0 to 5, for your own eyes. The host needs a message of its own.
     */
    emote(id: number): void;
    /**
     * Ends it. The host does the same when it hears of a shot.
     */
    end_emote(): void;
    /**
     * Height of the ground at one place.
     */
    height_at(x: number, z: number): number;
    /**
     * Heights of the ground, row by row along x, as many rows as columns.
     */
    heights(): Float32Array;
    /**
     * Starts from the realm in the host's welcome message. Throws when it cannot be read.
     */
    constructor(manifest_json: string);
    /**
     * Takes in a packet from the host. False when it was late, repeated or broken.
     */
    on_snapshot(bytes: Uint8Array | number[], now_ms: number): boolean;
    /**
     * Looks from a point in a direction: [distance, nx, ny, nz] of the first solid thing, or empty.
     */
    ray(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number): Float32Array;
    /**
     * The realm as JSON, cleaned: every value in it is safe to use.
     */
    realm(): string;
    /**
     * Something was taken away.
     */
    remove(id: string): void;
    /**
     * Seconds on the host's clock for what is on screen now.
     */
    seconds(now_ms: number): number;
    /**
     * How you stand after the latest step, as bits: 1 on something, 2 ducked, 4 ducked only because
     * there is no room to get up, 8 swimming, 16 just put here and still holding what you held before.
     */
    stance(): number;
    /**
     * One 60th of a second. `x` and `z` go from -1 to 1, `yaw` is in radians, buttons: 1 jump,
     * 2 run, 4 duck. Only a host whose welcome message has "duck" in `can` knows the last one.
     * Returns the packet for the host, empty until the first snapshot has arrived.
     */
    step(x: number, z: number, yaw: number, buttons: number): Uint8Array;
    /**
     * What a shot hits, as JSON: [distance, nx, ny, nz, id of the thing], or "" for nothing at all. The ground has no id.
     * It goes on through the things in `past`, because you have taken or opened them.
     */
    strike(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number, past: string[]): string;
    /**
     * What to draw now: [here, x, y, z, animation, players, then for each: id, x, y, z, yaw, animation,
     * things, then for each: slot, x, y, z, qx, qy, qz, qw]. `alpha` from 0 to 1 says how far we are
     * between the last step and the next.
     */
    view(now_ms: number, alpha: number): Float32Array;
}

/**
 * Runs a realm: call `step` sixty times a second, then deliver what `drain` and `snapshot` give.
 */
export class Host {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Alternating [recipient id or "0" for everyone, message JSON].
     */
    drain(): string[];
    /**
     * Lets somebody in: a player id, or 0 when the realm is full.
     */
    join(key: string, name: string, color: string, look: string, admin: boolean): number;
    /**
     * Somebody's connection has ended.
     */
    leave(id: number): void;
    /**
     * Opens a realm file. Throws when it cannot be read.
     */
    constructor(manifest_json: string);
    /**
     * A packet from a player's `Client.step`.
     */
    on_input(id: number, bytes: Uint8Array | number[]): void;
    /**
     * A message from a player: chat, building and so on.
     */
    on_message(id: number, json: string): void;
    /**
     * The realm file with everything built since.
     */
    save_json(): string;
    /**
     * The packet for this player's `Client.on_snapshot`.
     */
    snapshot(id: number): Uint8Array;
    /**
     * One 60th of a second. True when it is time to send everyone their snapshot.
     */
    step(): boolean;
    /**
     * True once after each change worth saving.
     */
    take_dirty(): boolean;
}

/**
 * What someone driving in direction `dir` (0 north, 1 east, 2 south, 3 west) sees at
 * crossing `i`, `j`: 0 go, 1 amber, 2 stop.
 */
export function city_light(i: number, j: number, dir: number, seconds: number): number;

/**
 * Where a realm's streets run and when its lights change, as JSON:
 * {kerb, cycle, go, amber, span, streets, lane}. Without a city there are no streets.
 * The page has rules of its own for this, and a test compares them with these two.
 */
export function city_plan(manifest_json: string): string;

/**
 * The address if it names a realm, otherwise "". Web pages and scripts are never let through.
 */
export function clean_address(s: string): string;

/**
 * Cleans a realm file somebody opens. What comes back looks like one that a host saved. Throws
 * when it isn't one.
 */
export function clean_realm(json: string): string;

/**
 * Words from a stranger, made safe to show, and cut after `most` characters.
 */
export function clean_text(s: string, most: number): string;

/**
 * From the middle of a body up to its eyes, in metres. Crouched, they are lower.
 */
export function eye_height(ducked: boolean): number;

/**
 * Farther than this no shot goes, in metres.
 */
export function shot_range(): number;

/**
 * How far a person's middle, which is the place that everything here gives, is above what they stand on.
 */
export function stand_height(): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_client_free: (a: number, b: number) => void;
    readonly __wbg_host_free: (a: number, b: number) => void;
    readonly city_light: (a: number, b: number, c: number, d: number) => number;
    readonly city_plan: (a: number, b: number) => [number, number, number, number];
    readonly clean_address: (a: number, b: number) => [number, number];
    readonly clean_realm: (a: number, b: number) => [number, number, number, number];
    readonly clean_text: (a: number, b: number, c: number) => [number, number];
    readonly client_add: (a: number, b: number, c: number) => [number, number];
    readonly client_car: (a: number) => [number, number];
    readonly client_car_near: (a: number) => number;
    readonly client_cars_near: (a: number) => [number, number];
    readonly client_city: (a: number) => [number, number];
    readonly client_corrections: (a: number) => number;
    readonly client_emote: (a: number, b: number) => void;
    readonly client_end_emote: (a: number) => void;
    readonly client_height_at: (a: number, b: number, c: number) => number;
    readonly client_heights: (a: number) => [number, number];
    readonly client_new: (a: number, b: number) => [number, number, number];
    readonly client_on_snapshot: (a: number, b: number, c: number, d: number) => number;
    readonly client_ray: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly client_realm: (a: number) => [number, number];
    readonly client_remove: (a: number, b: number, c: number) => void;
    readonly client_seconds: (a: number, b: number) => number;
    readonly client_stance: (a: number) => number;
    readonly client_step: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly client_strike: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => [number, number];
    readonly client_view: (a: number, b: number, c: number) => [number, number];
    readonly eye_height: (a: number) => number;
    readonly host_drain: (a: number) => [number, number];
    readonly host_join: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
    readonly host_leave: (a: number, b: number) => void;
    readonly host_new: (a: number, b: number) => [number, number, number];
    readonly host_on_input: (a: number, b: number, c: number, d: number) => void;
    readonly host_on_message: (a: number, b: number, c: number, d: number) => void;
    readonly host_save_json: (a: number) => [number, number];
    readonly host_snapshot: (a: number, b: number) => [number, number];
    readonly host_step: (a: number) => number;
    readonly host_take_dirty: (a: number) => number;
    readonly shot_range: () => number;
    readonly stand_height: () => number;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
