import { describe, it, expect, vi } from 'vitest';
import { DemoController, lerp, smoothstep } from '../game/demo.js';

// ============================================================
// Math helpers
// ============================================================
describe('lerp', () => {
    it('returns a when t=0', () => {
        expect(lerp(10, 20, 0)).toBe(10);
    });

    it('returns b when t=1', () => {
        expect(lerp(10, 20, 1)).toBe(20);
    });

    it('returns midpoint when t=0.5', () => {
        expect(lerp(0, 100, 0.5)).toBe(50);
    });

    it('clamps t > 1 to 1', () => {
        expect(lerp(0, 100, 2.0)).toBe(100);
    });

    it('clamps t < 0 to 0', () => {
        expect(lerp(0, 100, -1)).toBe(0);
    });
});

describe('smoothstep', () => {
    it('returns 0 at t=0', () => {
        expect(smoothstep(0)).toBe(0);
    });

    it('returns 1 at t=1', () => {
        expect(smoothstep(1)).toBe(1);
    });

    it('returns 0.5 at t=0.5', () => {
        expect(smoothstep(0.5)).toBe(0.5);
    });

    it('clamps t > 1', () => {
        expect(smoothstep(1.5)).toBe(1);
    });

    it('clamps t < 0', () => {
        expect(smoothstep(-0.5)).toBe(0);
    });
});

// ============================================================
// DemoController lifecycle
// ============================================================
describe('DemoController', () => {
    function makeApi() {
        return { endDemo: vi.fn() };
    }

    function makeSteps() {
        return [
            {
                duration: 1.0,
                onEnter: vi.fn(),
                onUpdate: vi.fn(),
                onExit: vi.fn(),
            },
            {
                duration: 2.0,
                onEnter: vi.fn(),
                onUpdate: vi.fn(),
                onExit: vi.fn(),
            },
        ];
    }

    it('calls onEnter for first step on start()', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        ctrl.start();
        expect(steps[0].onEnter).toHaveBeenCalledOnce();
        expect(steps[1].onEnter).not.toHaveBeenCalled();
    });

    it('advances to next step when duration elapsed via update()', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        ctrl.start();

        // Advance past first step (1.0s)
        ctrl.update(1.1);
        expect(steps[0].onExit).toHaveBeenCalledOnce();
        expect(steps[1].onEnter).toHaveBeenCalledOnce();
    });

    it('calls onUpdate each frame with elapsed and delta', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        ctrl.start();

        ctrl.update(0.3);
        expect(steps[0].onUpdate).toHaveBeenCalledWith(0.3, 0.3);

        ctrl.update(0.2);
        expect(steps[0].onUpdate).toHaveBeenCalledWith(0.5, 0.2);
    });

    it('calls onExit then onEnter on step transitions', () => {
        const api = makeApi();
        const callOrder = [];
        const steps = [
            {
                duration: 1.0,
                onEnter: vi.fn(),
                onUpdate: vi.fn(),
                onExit: vi.fn(() => callOrder.push('exit0')),
            },
            {
                duration: 2.0,
                onEnter: vi.fn(() => callOrder.push('enter1')),
                onUpdate: vi.fn(),
                onExit: vi.fn(),
            },
        ];
        const ctrl = new DemoController(api, steps);
        ctrl.start();
        ctrl.update(1.1);
        expect(callOrder).toEqual(['exit0', 'enter1']);
    });

    it('calls api.endDemo() when all steps complete', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        ctrl.start();

        ctrl.update(1.1); // finish step 0, start step 1
        ctrl.update(2.1); // finish step 1
        expect(api.endDemo).toHaveBeenCalledOnce();
    });

    it('stop() calls current step onExit and sets running = false', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        ctrl.start();

        ctrl.stop();
        expect(steps[0].onExit).toHaveBeenCalledOnce();
        expect(ctrl.running).toBe(false);
    });

    it('stop() mid-step does not crash', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        ctrl.start();
        ctrl.update(0.5);
        expect(() => ctrl.stop()).not.toThrow();
        expect(ctrl.running).toBe(false);
    });

    it('update() is a no-op when not running', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        // Never started
        ctrl.update(1.0);
        expect(steps[0].onUpdate).not.toHaveBeenCalled();
    });

    it('stop() before start() does not crash', () => {
        const api = makeApi();
        const steps = makeSteps();
        const ctrl = new DemoController(api, steps);
        expect(() => ctrl.stop()).not.toThrow();
    });
});
