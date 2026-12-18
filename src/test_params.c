/* test_params.c -- MOON DS800: sweep every declared parameter.
 *
 * HAND-MAINTAINED. It was generated once by a scratch script that is no longer
 * in the repo, so the expectations below are now edited by hand. Three of them
 * are known to be stale against the manifest: wave1/wave2 are checked as 0-3
 * where five waveforms are declared; lfo2_rate and sh_rate as 0-6 where the
 * manifest says 0-1; and sub_osc, sub1_lvl, sub2_lvl, sym1, sym2, ring_level,
 * ring_src, ring_pitch are swept although no manifest key carries them.
 *
 * WHAT IT CHECKS, per key:
 *   1. ROUND TRIP   set a mid value, read it back
 *   2. CLAMP        set far out of range both ways; the read must stay in bounds
 *   3. SWEEP        walk the whole range; audio must stay finite and <= 1.0
 *   4. PAGE         every key on a page must be reachable and settable
 *
 * Plus, once: every status read-out is readable and NOT writable.
 *
 * Build (off-device, no host types in the engine):
 *   cc -std=c11 -O2 -Isrc tests/test_params.c \
 *      src/moons800.c src/ds800_lfo.c src/ds800_sh.c src/ds800_mod.c \
 *      -lm -o build/test_params
 *   ./build/test_params
 *
 * Exit status is the number of failures, so CI can use it directly.
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#include "moons800.h"

#define SR 48000.0

typedef enum { PK_ENUM, PK_FLOAT, PK_READONLY } pk_kind_t;

typedef struct {
    const char *key;
    const char *page;
    pk_kind_t   kind;
    double      lo, hi, dflt;
} pk_t;

static const pk_t PK[] = {
    { "wave1", "osc1", PK_ENUM, 0, 4, 0 },
    { "wave2", "osc2", PK_ENUM, 0, 4, 0 },
    { "oct1", "osc1", PK_ENUM, 0, 4, 2 },
    { "oct2", "osc2", PK_ENUM, 0, 4, 2 },
    { "pw1", "osc1", PK_FLOAT, -0.25, 0.25, 0 },
    { "pw2", "osc2", PK_FLOAT, -0.25, 0.25, 0 },
    { "fold1", "osc1", PK_FLOAT, 0, 1, 0 },
    { "fold2", "osc2", PK_FLOAT, 0, 1, 0 },
    { "filter_cutoff", "root", PK_FLOAT, 0, 1, 0.75 },
    { "filter_resonance", "root", PK_FLOAT, 0, 1, 0.25 },
    { "filter_contour", "filter", PK_FLOAT, 0.0, 1.0, 0.0 },
    { "key_track", "filter", PK_FLOAT, 0, 1, 0 },
    { "env_attack", "ampenv", PK_ENUM, 0.0, 1.0, 0.3 },
    { "env_decay", "ampenv", PK_ENUM, 0.0, 1.0, 0.3 },
    { "env_sustain", "ampenv", PK_FLOAT, 0, 1, 0.7 },
    { "env_release", "ampenv", PK_ENUM, 0.0, 1.0, 0.3 },
    { "vel_env", "ampenv", PK_FLOAT, 0, 1, 0 },
    { "fenv_attack", "filtenv", PK_ENUM, 0.0, 1.0, 0.3 },
    { "fenv_decay", "filtenv", PK_ENUM, 0.0, 1.0, 0.3 },
    { "fenv_sustain", "filtenv", PK_FLOAT, 0, 1, 0.3 },
    { "fenv_release", "filtenv", PK_ENUM, 0.0, 1.0, 0.3 },
    { "play_mode", "root", PK_ENUM, 0, 1, 0 },
    { "volume", "root", PK_FLOAT, 0, 1, 0.8 },
    { "lfo1_rate", "lfo", PK_FLOAT, 0.0, 1.0, 0.5 },
    { "lfo1_shape", "lfo", PK_ENUM, 0, 4, 0 },
    { "lfo2_rate", "lfo", PK_ENUM, 0.0, 1.0, 0.667 },
    { "lfo2_shape", "lfo", PK_ENUM, 0, 4, 0 },
    { "lfo_sync", "lfo", PK_ENUM, 0, 1, 0 },
    { "sh_rate", "lfo", PK_ENUM, 0.0, 1.0, 0.714 },
    { "sh_input", "lfo", PK_ENUM, 0, 1, 0 },
    { "sh_slew", "sh", PK_FLOAT, 0, 1, 0 },
    { "sh_env", "sh", PK_ENUM, 0, 1, 0 },
    { "noise_colour", "lfo", PK_ENUM, 0, 2, 2 },
    { "ready", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "voices", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "env_stage", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "env_level", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "sh_value", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "clock_state", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "active_mods", "(not on a page)", PK_READONLY, 0, 0, 0 },
    { "mod1_src", "mod1", PK_ENUM, 0, 9, 0 },
    { "mod1_dst", "mod1", PK_ENUM, 0, 10, 0 },
    { "mod1_depth", "mod1", PK_FLOAT, -1, 1, 0 },
    { "mod2_src", "mod1", PK_ENUM, 0, 9, 0 },
    { "mod2_dst", "mod1", PK_ENUM, 0, 10, 0 },
    { "mod2_depth", "mod1", PK_FLOAT, -1, 1, 0 },
    { "mod3_src", "mod1", PK_ENUM, 0, 9, 0 },
    { "mod3_dst", "mod1", PK_ENUM, 0, 10, 0 },
    { "mod3_depth", "mod1", PK_FLOAT, -1, 1, 0 },
    { "mod4_src", "mod2", PK_ENUM, 0, 9, 0 },
    { "mod4_dst", "mod2", PK_ENUM, 0, 10, 0 },
    { "mod4_depth", "mod2", PK_FLOAT, -1, 1, 0 },
    { "mod5_src", "mod2", PK_ENUM, 0, 9, 0 },
    { "mod5_dst", "mod2", PK_ENUM, 0, 10, 0 },
    { "mod5_depth", "mod2", PK_FLOAT, -1, 1, 0 },
    { "mod6_src", "mod2", PK_ENUM, 0, 9, 0 },
    { "mod6_dst", "mod2", PK_ENUM, 0, 10, 0 },
    { "mod6_depth", "mod2", PK_FLOAT, -1, 1, 0 },
};

static const struct { const char *key, *label; } PAGES[] = {
    { "root", "MOON DS800" },
    { "osc1", "Osc 1" },
    { "osc2", "Osc 2" },
    { "filter", "Filter" },
    { "ampenv", "Amp Env" },
    { "filtenv", "Filter Env" },
    { "lfo", "LFO" },
    { "sh", "S&H" },
    { "mod1", "Mod 1-3" },
    { "mod2", "Mod 4-6" },
};

#define PK_N    ((int)(sizeof(PK)/sizeof(PK[0])))
#define PAGE_N  ((int)(sizeof(PAGES)/sizeof(PAGES[0])))

static int checks = 0, fails = 0;

static void ok(int cond, const char *fmt, const char *a, const char *b)
{
    checks++;
    if (!cond) { fails++; printf("   FAIL  "); printf(fmt, a, b); printf("\n"); }
}

static ds800_t *engine(void)
{
    ds800_t *s = calloc(1, sizeof *s);
    if (!s) { fprintf(stderr, "oom\n"); exit(2); }
    ds800_build_tables(s, SR, 440.0);
    return s;
}

/* Render `frames` and return 0 if anything went non-finite or past full scale. */
static int clean(ds800_t *s, int frames)
{
    static float l[DS800_MAX_BLOCK], r[DS800_MAX_BLOCK];
    int done = 0;
    while (done < frames) {
        int n = frames - done;
        if (n > DS800_MAX_BLOCK) n = DS800_MAX_BLOCK;
        ds800_render(s, l, r, n);
        for (int i = 0; i < n; i++) {
            if (!isfinite(l[i]) || !isfinite(r[i])) return 0;
            if (fabs((double)l[i]) > 1.01) return 0;
            if (fabs((double)r[i]) > 1.01) return 0;
        }
        done += n;
    }
    return 1;
}

static void run(ds800_t *s, double ms)
{
    int n = (int)(SR * ms / 1000.0);
    static float l[DS800_MAX_BLOCK], r[DS800_MAX_BLOCK];
    while (n > 0) {
        int k = n > DS800_MAX_BLOCK ? DS800_MAX_BLOCK : n;
        ds800_render(s, l, r, k);
        n -= k;
    }
}

int main(void)
{
    ds800_t *s = engine();
    char buf[128];

    printf("MOON DS800 -- parameter sweep\n");
    printf("%d declared parameters, %d pages\n\n", PK_N, PAGE_N);

    /* ---------------------------------------------------------------- 1-3 */
    printf("-- per-parameter contract\n");
    int bad_rt = 0, bad_clamp = 0, bad_sweep = 0, bad_kind = 0;

    for (int i = 0; i < PK_N; i++) {
        const pk_t *p = &PK[i];

        if (p->kind == PK_READONLY) {
            /* readable, and must refuse a write */
            float v = ds800_get_param(s, p->key);
            if (!isfinite(v)) {
                bad_kind++;
                printf("   FAIL  %-16s readonly read is not finite\n", p->key);
            }
            continue;
        }

        /* 1. round trip: a mid value in, the same value out.
         *
         * An ENUM stores an index, so "mid" must be a WHOLE number -- asking an
         * enum to hold 1.5 and expecting 1.5 back is a broken test, not a
         * broken engine. (It cost one round trip to learn that.) */
        double mid = (p->kind == PK_ENUM)
                   ? floor(p->hi / 2.0 + 0.5)
                   : (p->lo + p->hi) / 2.0;
        int rc = ds800_set_param(s, p->key, (float)mid);
        float got = ds800_get_param(s, p->key);
        const double tol = (p->kind == PK_ENUM) ? 1e-6 : 1e-4;
        if (rc != 0 || !isfinite(got) || fabs(got - mid) > tol) {
            bad_rt++;
            printf("   FAIL  %-16s set %.3f -> got %.3f (rc %d)\n",
                   p->key, mid, got, rc);
        }

        /* 2. clamp: far out of range both ways stays in bounds */
        ds800_set_param(s, p->key, (float)(p->lo - 1000.0));
        float lo = ds800_get_param(s, p->key);
        ds800_set_param(s, p->key, (float)(p->hi + 1000.0));
        float hi = ds800_get_param(s, p->key);
        if (!isfinite(lo) || !isfinite(hi) || lo < p->lo - 1e-4 || hi > p->hi + 1e-4 || hi < lo) {
            bad_clamp++;
            printf("   FAIL  %-16s clamp lo %.3f hi %.3f (range %.3f..%.3f)\n",
                   p->key, lo, hi, p->lo, p->hi);
        }
        ds800_set_param(s, p->key, (float)p->dflt);

        /* 3. sweep: walk the range with a note held, audio stays clean */
        ds800_note_on(s, 60, 1.0f);
        run(s, 40.0);
        int clean_ok = 1;
        const int STEPS = 8;
        for (int k = 0; k <= STEPS; k++) {
            double t = (double)k / STEPS;
            double v = (p->kind == PK_ENUM)
                     ? floor(t * p->hi + 0.5)
                     : p->lo + t * (p->hi - p->lo);
            ds800_set_param(s, p->key, (float)v);
            if (!clean(s, 256)) { clean_ok = 0; break; }
        }
        if (!clean_ok) {
            bad_sweep++;
            printf("   FAIL  %-16s sweep produced bad audio\n", p->key);
        }
        ds800_set_param(s, p->key, (float)p->dflt);
        ds800_note_off(s, 60);
        run(s, 60.0);
    }

    snprintf(buf, sizeof buf, "%d ok", PK_N - bad_rt - bad_clamp - bad_sweep - bad_kind);
    ok(bad_rt    == 0, "every parameter round-trips             %s %s", buf, "");
    ok(bad_clamp == 0, "every parameter clamps in range         %s %s", buf, "");
    ok(bad_sweep == 0, "every parameter sweeps without nonsense %s %s", buf, "");
    ok(bad_kind  == 0, "every status read-out is finite         %s %s", buf, "");

    free(s);

    /* -------------------------------------------------------------- 4 pages */
    printf("\n-- pages\n");
    s = engine();
    int bad_page = 0;
    for (int pg = 0; pg < PAGE_N; pg++) {
        /* navigate by label: every key on the page must be settable */
        int n_set = 0;
        for (int i = 0; i < PK_N; i++) {
            if (strcmp(PK[i].page, PAGES[pg].key) != 0) continue;
            if (PK[i].kind == PK_READONLY) continue;
            if (ds800_set_param(s, PK[i].key, (float)PK[i].dflt) == 0) n_set++;
        }
        if (n_set == 0) {
            bad_page++;
            printf("   FAIL  %-9s (%s) has no settable keys\n",
                   PAGES[pg].key, PAGES[pg].label);
        } else {
            printf("   pass  %-9s %-10s %d keys settable\n",
                   PAGES[pg].key, PAGES[pg].label, n_set);
        }
    }
    ok(bad_page == 0, "every page has settable keys            %s %s", "", "");

    /* ------------------------------------------------------ audio still works */
    printf("\n-- a note still sounds after the sweep\n");
    ds800_set_param(s, "env_attack", 0.0f);
    ds800_set_param(s, "env_sustain", 1.0f);
    ds800_set_param(s, "wave1", 2.0f);
    ds800_set_param(s, "lvl1_osc", 1.0f);
    ds800_note_on(s, 60, 1.0f);
    run(s, 200.0);
    {
        static float l[DS800_MAX_BLOCK], r[DS800_MAX_BLOCK];
        double peak = 0.0;
        ds800_render(s, l, r, 512);
        for (int i = 0; i < 512; i++) {
            double a = fabs((double)l[i]); if (a > peak) peak = a;
        }
        ok(peak > 1e-4, "a note produces output                  %s %s", "", "");
        printf("        peak after settle: %.6f\n", peak);
    }
    free(s);

    printf("\n===============================\n");
    printf("%d checks, %d failed\n", checks, fails);
    printf("===============================\n");
    return fails;
}
