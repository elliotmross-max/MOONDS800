/* test_engine.c -- MOON DS800 regression tests, off-device.
 *
 * Drives the real plugin wrapper through the v2 API, and reaches into the
 * engine where the only honest check is its state.
 *
 *   bash scripts/test.sh
 *
 * Exit status is the number of failed checks.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../src/schwung_moons800.c"

#define SR 44100.0

static int checks, fails;

static void check(int cond, const char *what)
{
    checks++;
    if (!cond) { fails++; printf("FAIL  %s\n", what); }
}

/* ---- plugin helpers ------------------------------------------------- */

static plugin_api_v2_t *api;
static ds800_instance_t *w;              /* the wrapper's instance */

static void fresh(void)
{
    if (w) api->destroy_instance(w);
    w = (ds800_instance_t *)api->create_instance(".", NULL);
}

static void set(const char *k, const char *v) { api->set_param(w, k, v); }

static void setf(const char *k, double v)
{
    char b[32];
    snprintf(b, sizeof b, "%g", v);
    set(k, b);
}

static double get(const char *k)
{
    char b[64];
    if (api->get_param(w, k, b, sizeof b) < 0) return -1e9;
    return atof(b);
}

static void midi(int status, int d1, int d2)
{
    uint8_t m[3] = { (uint8_t)status, (uint8_t)d1, (uint8_t)d2 };
    api->on_midi(w, m, 3, 0);
}

/* Render `ms`, returning the left channel in a static buffer. */
static double cap[44100 * 8];
static int render(double ms)
{
    int16_t out[256];
    int total = (int)(SR * ms / 1000.0), done = 0;
    while (done < total) {
        int n = total - done > 128 ? 128 : total - done;
        api->render_block(w, out, n);
        for (int i = 0; i < n; i++) cap[done + i] = out[i * 2] / 32767.0;
        done += n;
    }
    return total;
}

static double rms(int from, int to)
{
    double mean = 0, s = 0;
    for (int i = from; i < to; i++) mean += cap[i];
    mean /= to - from;
    for (int i = from; i < to; i++) s += (cap[i] - mean) * (cap[i] - mean);
    return sqrt(s / (to - from));
}

static double peak(int from, int to)
{
    double p = 0;
    for (int i = from; i < to; i++) if (fabs(cap[i]) > p) p = fabs(cap[i]);
    return p;
}

static double power_at(double hz, int n)          /* Goertzel */
{
    double c = 2.0 * cos(2.0 * M_PI * hz / SR), s1 = 0, s2 = 0;
    for (int i = 0; i < n; i++) {
        double s0 = cap[i] + c * s1 - s2;
        s2 = s1; s1 = s0;
    }
    return (s1 * s1 + s2 * s2 - c * s1 * s2) / ((double)n * n);
}

static double brightness(int n)                   /* high-frequency share */
{
    double d = 0, e = 1e-12;
    for (int i = 1; i < n; i++) {
        d += (cap[i] - cap[i - 1]) * (cap[i] - cap[i - 1]);
        e += cap[i] * cap[i];
    }
    return d / e;
}

/* An open, static voice: no filter movement, instant attack, full sustain. */
static void plain(void)
{
    fresh();
    set("filter_cutoff", "1");
    set("filter_resonance", "0");
    set("env_attack", "0");
    set("env_sustain", "1");
}

/* ---- engine helpers ------------------------------------------------- */

static ds800_t eng;

static void engine(void) { ds800_build_tables(&eng, SR, 440.0); }

static void erender(double ms)
{
    float l[128], r[128];
    int total = (int)(SR * ms / 1000.0);
    while (total > 0) {
        int n = total > 128 ? 128 : total;
        ds800_render(&eng, l, r, n);
        total -= n;
    }
}

static ds800_voice_t *playing(int note)
{
    for (int i = 0; i < DS800_VOICES; i++)
        if (eng.voice[i].active && eng.voice[i].note == note) return &eng.voice[i];
    return NULL;
}

/* ---- a very small reader for the two JSON blobs we serve ------------ */

/* Finds the object declaring `key`, returns its "options" as a|b|c. */
static int options_of(const char *json, const char *key, char *out, size_t len)
{
    char needle[64];
    snprintf(needle, sizeof needle, "\"key\":\"%s\"", key);
    const char *p = json;
    out[0] = '\0';
    while ((p = strstr(p, needle)) != NULL) {
        const char *end = strchr(p, '}');
        const char *o = strstr(p, "\"options\":[");
        p += strlen(needle);
        if (!o || !end || o > end) continue;
        o += strlen("\"options\":[");
        size_t n = 0;
        while (*o && *o != ']' && n + 1 < len) {
            if (*o == ',') out[n++] = '|';
            else if (*o != '"') out[n++] = *o;
            o++;
        }
        out[n] = '\0';
        return 1;
    }
    return 0;
}

static char chain_json[65536], hier_json[65536];

/* ---- the tests ------------------------------------------------------ */

static void test_metadata(void)
{
    static const char *DST = "None|LP Cutoff|Cutoff 2|Resonance|Pitch|Pulse Width|VCA|Fold";
    static const char *SRC = "None|LFO 1|LFO 2|S&H|Clock|Amp Env|Filter Env|Osc 2|Pressure|Keytrack";
    const char *blobs[3] = { chain_json, hier_json, ds800_ui_hierarchy() };
    const char *names[3] = { "chain_params", "ui_hierarchy", "engine ui_hierarchy" };
    char got[512], msg[640];

    for (int b = 0; b < 3; b++) {
        for (int slot = 1; slot <= 6; slot++) {
            char key[32];
            snprintf(key, sizeof key, "mod%d_dst", slot);
            options_of(blobs[b], key, got, sizeof got);
            snprintf(msg, sizeof msg, "%s %s lists the engine's destinations (got %s)", names[b], key, got);
            check(!strcmp(got, DST), msg);
            snprintf(key, sizeof key, "mod%d_src", slot);
            options_of(blobs[b], key, got, sizeof got);
            snprintf(msg, sizeof msg, "%s %s lists the engine's sources", names[b], key);
            check(!strcmp(got, SRC), msg);
        }
        options_of(blobs[b], "noise_colour", got, sizeof got);
        snprintf(msg, sizeof msg, "%s noise_colour names match the sound (got %s)", names[b], got);
        check(!strcmp(got, "White|Pink|Low"), msg);
    }
}

/* Every declared parameter accepts its range, reads it back, and starts at
 * its declared default. */
static void test_every_parameter(void)
{
    const char *p = strchr(chain_json, '{');
    int seen = 0;
    char msg[200];
    while (p) {
        const char *end = strchr(p, '}');
        const char *k = strstr(p, "\"key\":\"");
        if (!end || !k || k > end) break;
        char key[32], obj[600], opts[512];
        sscanf(k + 7, "%31[^\"]", key);
        size_t n = (size_t)(end - p) + 1;
        if (n >= sizeof obj) n = sizeof obj - 1;
        memcpy(obj, p, n);
        obj[n] = '\0';
        p = strchr(end, '{');

        if (!strcmp(key, "ready") || !strcmp(key, "voices") ||
            !strcmp(key, "sh_value") || !strcmp(key, "clock_state")) continue;
        seen++;
        fresh();

        const char *d = strstr(obj, "\"default\":");
        if (d) {
            snprintf(msg, sizeof msg, "%s starts at its declared default", key);
            check(fabs(get(key) - atof(d + 10)) < 2e-3, msg);
        }
        if (options_of(obj, key, opts, sizeof opts)) {
            int count = 1;
            for (const char *c = opts; *c; c++) count += *c == '|';
            for (int i = 0; i < count; i++) {
                setf(key, i);
                snprintf(msg, sizeof msg, "%s option %d reads back", key, i);
                check((int)get(key) == i, msg);
            }
            setf(key, count + 5);
            snprintf(msg, sizeof msg, "%s clamps a too-large index", key);
            check((int)get(key) == count - 1, msg);
        } else {
            const char *mn = strstr(obj, "\"min\":"), *mx = strstr(obj, "\"max\":");
            double lo = mn ? atof(mn + 6) : 0, hi = mx ? atof(mx + 6) : 1;
            double tries[3] = { lo, hi, (lo + hi) / 2 };
            for (int i = 0; i < 3; i++) {
                setf(key, tries[i]);
                snprintf(msg, sizeof msg, "%s reads back %g", key, tries[i]);
                check(fabs(get(key) - tries[i]) < 2e-3, msg);
            }
            setf(key, hi + 10);
            snprintf(msg, sizeof msg, "%s clamps above its maximum", key);
            check(fabs(get(key) - hi) < 2e-3, msg);
        }
    }
    check(seen >= 55, "chain_params was walked");
}

static void test_state_and_bad_input(void)
{
    static char state[8192], again[8192];
    fresh();
    set("filter_cutoff", "0.31"); set("wave1", "4"); set("noise_colour", "2");
    set("mod4_src", "3"); set("mod4_dst", "7"); set("mod4_depth", "-0.5");
    api->get_param(w, "state", state, sizeof state);
    fresh();
    set("state", state);
    api->get_param(w, "state", again, sizeof again);
    check(!strcmp(state, again), "a saved state restores exactly");

    fresh();
    set("bogus_key", "1");
    char b[32];
    check(api->get_param(w, "bogus_key", b, sizeof b) < 0, "unknown keys are not remembered");

    static const char *bad[] = { "nan", "inf", "-inf", "1e999" };
    static const char *keys[] = { "filter_cutoff", "filter_resonance", "volume",
                                  "osc1_lvl", "pw1", "mod1_depth", "sh_slew" };
    float l[128], r[128];
    int finite = 1, kept = 1;
    for (int i = 0; i < 4; i++) {
        for (int k = 0; k < 7; k++) {
            fresh();
            double before = get(keys[k]);
            set(keys[k], bad[i]);
            if (get(keys[k]) != before) kept = 0;
            midi(0x90, 60, 100);
            for (int blk = 0; blk < 20; blk++) {
                ds800_render(&w->engine, l, r, 128);
                for (int s = 0; s < 128; s++) if (!isfinite(l[s])) finite = 0;
            }
        }
    }
    check(finite, "not-a-number and infinity never reach the audio");
    check(kept, "not-a-number and infinity are ignored by set_param");

    fresh();
    set("state", "{\"filter_cutoff\":nan,\"volume\":inf}");
    check(fabs(get("filter_cutoff") - 0.75) < 1e-3 && fabs(get("volume") - 0.8) < 1e-3,
          "a corrupt saved state is ignored value by value");
}

static void test_sub_oscillator(void)
{
    static const char *wave[2] = { "0", "2" };          /* pulse, saw */
    for (int i = 0; i < 2; i++) {
        plain();
        set("wave1", wave[i]); set("wave2", wave[i]);
        set("osc1_lvl", "0"); set("osc2_lvl", "0"); set("sub_lvl", "1");
        midi(0x90, 69, 100);                            /* 440 Hz */
        render(300);
        int n = render(1000);
        double sub = power_at(220, n), core = power_at(440, n);
        check(sub > 1e-4 && sub > 2.0 * core,
              i ? "saw sub sounds one octave down" : "pulse sub sounds one octave down");
    }
}

static void test_pulse_width(void)
{
    double level[2], top[2];
    for (int i = 0; i < 2; i++) {
        plain();
        set("osc2_lvl", "0");
        set("pw1", i ? "0.25" : "-0.25");
        midi(0x90, 45, 100);
        render(300);
        int n = render(500);
        level[i] = rms(0, n);
        top[i] = peak(0, n);
    }
    check(fabs(20 * log10(level[1] / level[0])) < 1.0, "PW is equally loud either side of centre");
    check(top[1] < 1.5 * top[0], "PW does not multiply the peak level");
}

static void test_voices(void)
{
    engine();                                   /* stolen note, poly */
    int chord[4] = { 60, 64, 67, 72 };
    for (int i = 0; i < 4; i++) ds800_note_on(&eng, chord[i], 0.8f);
    erender(50);
    ds800_note_on(&eng, 76, 0.8f);              /* steals 60 */
    ds800_note_off(&eng, 60);
    check(playing(76) && !playing(76)->releasing, "releasing a stolen note leaves the new one playing");

    engine();                                   /* stolen note, mono */
    ds800_set_param(&eng, "play_mode", 1);
    ds800_note_on(&eng, 60, 0.8f);
    ds800_note_on(&eng, 64, 0.8f);
    ds800_note_off(&eng, 60);
    check(!eng.voice[0].releasing && eng.voice[0].note == 64, "mono: releasing the first key keeps the second");

    engine();                                   /* steal a tail first */
    for (int i = 0; i < 4; i++) ds800_note_on(&eng, chord[i], 0.8f);
    erender(50);
    ds800_note_off(&eng, 72);
    erender(5);
    ds800_note_on(&eng, 76, 0.8f);
    check(playing(60) && playing(76) && !playing(72), "a releasing voice is stolen before a held one");

    engine();                                   /* no click on reuse */
    ds800_set_param(&eng, "play_mode", 1);
    ds800_note_on(&eng, 60, 0.8f);
    check(eng.voice[0].phase[0] == 0.0, "a silent voice starts at the top of its cycle");
    erender(13);
    double ph = eng.voice[0].phase[0];
    ds800_note_on(&eng, 64, 0.8f);
    check(eng.voice[0].phase[0] == ph, "a sounding voice keeps its phase on a new note");

    plain();                                    /* mono fallback velocity */
    set("play_mode", "1"); set("vel_env", "1");
    midi(0x90, 60, 25);
    render(500);
    int n = render(200);
    double soft = rms(0, n);
    midi(0x90, 64, 127);
    render(200);
    midi(0x80, 64, 0);
    render(800);
    n = render(200);
    double back = rms(0, n);
    check(back > 0.6 * soft && back < 1.6 * soft, "mono falls back at the held key's own velocity");

    double first[2];
    for (int i = 0; i < 2; i++) {               /* velocity reaches attack */
        fresh();
        set("vel_env", "1"); set("env_sustain", "1"); set("env_decay", "0.7");
        set("env_attack", "0.1");
        midi(0x90, 60, i ? 127 : 25);
        n = render(30);
        first[i] = peak(0, n);
    }
    check(first[0] < 0.5 * first[1], "a soft key starts soft when Velocity is up");

    engine();                                   /* high notes stay bounded */
    ds800_set_param(&eng, "oct1", 4);
    ds800_set_param(&eng, "oct2", 4);
    ds800_note_on(&eng, 127, 1.0f);
    erender(200);
    check(eng.voice[0].phase[0] >= 0 && eng.voice[0].phase[0] < 1 &&
          eng.voice[0].phase[1] >= 0 && eng.voice[0].phase[1] < 1,
          "oscillator phase stays in range at the very top of the keyboard");

    fresh();                                    /* voice count */
    check(get("voices") == 0, "voices reads 0 when idle");
    midi(0x90, 60, 100); midi(0x90, 64, 100);
    render(10);
    check(get("voices") == 2, "voices counts what is sounding");
    midi(0x80, 60, 0); midi(0x80, 64, 0);
    render(3000);
    check(get("voices") == 0, "voices returns to 0 after release");
}

static void test_midi_panic(void)
{
    fresh();
    set("play_mode", "1");
    midi(0x90, 64, 100); midi(0x90, 60, 100);
    render(13);
    double ph = w->engine.voice[0].phase[0];
    midi(0xB0, 123, 0);
    check(w->engine.held_count == 0 && w->engine.voice[0].releasing &&
          w->engine.voice[0].phase[0] == ph, "All Notes Off releases without retriggering");
    render(3000);
    check(get("voices") == 0, "All Notes Off ends every note");

    fresh();
    set("env_release", "1");
    midi(0x90, 60, 100); midi(0x90, 64, 100);
    render(100);
    midi(0xB0, 120, 0);
    int n = render(20);
    check(peak(0, n) == 0.0 && get("voices") == 0, "All Sound Off is silent at once");
}

static void test_noise_colour(void)
{
    double br[3];
    for (int i = 0; i < 3; i++) {
        plain();
        set("osc1_lvl", "0"); set("osc2_lvl", "0"); set("noise_lvl", "1");
        setf("noise_colour", i);
        midi(0x90, 60, 100);
        render(200);
        br[i] = brightness(render(500));
    }
    check(br[0] > 1.3 * br[1] && br[1] > 1.3 * br[2], "noise gets darker from White to Pink to Low");

    for (int i = 0; i < 3; i++) {
        engine();
        ds800_set_param(&eng, "noise_colour", (float)i);
        double a = eng.voice[0].sh.noise_col_a;
        ds800_set_param(&eng, "filter_cutoff", 0.5f);
        erender(10);
        check(eng.voice[0].sh.noise_col_a == a, "S&H noise colour survives turning another knob");
    }
}

static void test_lfo_sync(void)
{
    for (int sync = 0; sync < 2; sync++) {
        fresh();
        setf("lfo_sync", sync);
        midi(0x90, 60, 100);
        render(137);
        midi(0x80, 60, 0);
        render(2000);
        midi(0x90, 60, 100);
        double ph = w->engine.voice[0].lfo1.phase;
        check(sync ? ph == 0.0 : ph != 0.0,
              sync ? "LFO Sync restarts the LFO on each note" : "without Sync the LFO runs on");
    }
}

static void test_sustain_is_live(void)
{
    engine();
    ds800_set_param(&eng, "env_attack", 0.0f);
    ds800_set_param(&eng, "env_decay", 0.2f);
    ds800_set_param(&eng, "env_sustain", 1.0f);
    ds800_note_on(&eng, 60, 1.0f);
    erender(1000);
    ds800_set_param(&eng, "env_sustain", 0.25f);
    float l[1], r[1];
    double before = eng.voice[0].env_amp.level, step = 0;
    for (int i = 0; i < 4410; i++) {
        ds800_render(&eng, l, r, 1);
        double d = fabs(eng.voice[0].env_amp.level - before);
        if (d > step) step = d;
        before = eng.voice[0].env_amp.level;
    }
    check(fabs(eng.voice[0].env_amp.level - 0.25) < 1e-3, "a held note follows the sustain knob");
    check(step < 0.01, "and follows it without a jump");
}

static void test_tails_reach_zero(void)
{
    engine();
    ds800_set_param(&eng, "env_sustain", 0.0f);
    ds800_set_param(&eng, "env_decay", 0.1f);
    ds800_set_param(&eng, "fenv_sustain", 0.0f);
    ds800_set_param(&eng, "fenv_decay", 0.1f);
    ds800_note_on(&eng, 60, 1.0f);
    erender(2000);
    check(eng.voice[0].env_amp.level == 0.0 && eng.voice[0].env_filt.level == 0.0,
          "a decayed envelope is exactly zero, not a denormal");
}

int main(void)
{
    api = move_plugin_init_v2(NULL);
    fresh();
    api->get_param(w, "chain_params", chain_json, sizeof chain_json);
    api->get_param(w, "ui_hierarchy", hier_json, sizeof hier_json);

    test_metadata();
    test_every_parameter();
    test_state_and_bad_input();
    test_sub_oscillator();
    test_pulse_width();
    test_voices();
    test_midi_panic();
    test_noise_colour();
    test_lfo_sync();
    test_sustain_is_live();
    test_tails_reach_zero();

    api->destroy_instance(w);
    printf("%d checks, %d failed\n", checks, fails);
    return fails > 100 ? 100 : fails;
}
