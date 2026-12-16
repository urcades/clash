//! The clone wraps its wounds (`game/client/mend.js`): with a roll, a hand
//! and a wound worth it, it backs away from the player, then stands and
//! wraps; a blow ends the wrap. Line for line over the page's records; its
//! memory `m` goes in and comes back. `limit` the page's (its place's half
//! less 1.5 m).

use crate::js::JsF64;
use crate::js;
use crate::val::Val;

const STEP: f64 = 2.0;
const AGAIN_MS: f64 = 400.0;

/// Whether these wounds are worth a roll.
pub fn wants(ctx: &Val, k: &Val) -> bool {
    if !ctx.truthy() || ctx.get("down").truthy() || matches!(ctx.get("bandages"), Val::Bool(false)) || !(ctx.get("rolls").num() > 0.0) || !(ctx.get("hands").num() > 0.0) {
        return false;
    }
    let open: Vec<&Val> = ctx.get("wounds").items().iter().filter(|w| w.get("drain").num() > 0.0 && !w.get("core").truthy() && !w.get("plugged").truthy()).collect();
    if open.is_empty() {
        return false;
    }
    if ctx.get("force").truthy() {
        return true;
    }
    open.iter().any(|w| w.get("artery").truthy() || w.get("drain").num() >= k.get("wrapUl").num()) || ctx.get("woozy").num() > 0.0
}

fn inc(m: &mut Val, key: &str) {
    let x = m.get(key).num() + 1.0;
    m.set(key, Val::Num(x));
}
fn obj(kv: &[(&str, Val)]) -> Val {
    let mut o = Val::obj();
    for (k, v) in kv {
        o.set(k, v.clone());
    }
    o
}
fn over(d: &Val, kv: &[(&str, Val)]) -> Val {
    let mut o = d.spread();
    for (k, v) in kv {
        o.set(k, v.clone());
    }
    o
}

/// `Mend.decide` → { decision, line, say, wrapping } (its decision `d`
/// itself handed back as is).
pub fn decide(m: &mut Val, view: &Val, d: &Val, ctx: &Val, k: &Val, now: f64, limit: f64, z_more: f64) -> Val {
    let wrapping = m.get("state").is("wrap");
    let out = |line: Val, say: Val, w: bool| obj(&[("decision", d.clone()), ("line", line), ("say", say), ("wrapping", w.into())]);
    if ctx.truthy() && ctx.get("struck").truthy() && !m.get("state").is("idle") {
        m.set("state", "idle".into());
        m.set("retryAt", Val::Num(now + k.get("retryMs").num()));
        inc(m, "interrupted");
        return out(if wrapping { "wrap-stop 2".into() } else { Val::Null }, "a blow: the wrap waits".into(), false);
    }
    if !wants(ctx, k) || (!ctx.get("force").truthy() && now < m.get("retryAt").num()) {
        if wrapping {
            m.set("state", "idle".into());
            return out("wrap-stop 2".into(), Val::Null, false);
        }
        m.set("state", "idle".into());
        return out(Val::Null, Val::Null, wrapping);
    }
    if !view.truthy() || !view.get("self").truthy() || !view.get("other").truthy() {
        return out(Val::Null, Val::Null, wrapping);
    }
    let (sp, op) = (view.get("self").get("pos"), view.get("other").get("pos"));
    let mm = [sp.n(0), sp.n(2)];
    let pp = [op.n(0), op.n(2)];
    let (dx, dz) = (mm[0] - pp[0], mm[1] - pp[1]);
    let dist = js::hypot(dx, dz);
    let here = Val::pair(mm[0], mm[1]);
    let still = || {
        over(d, &[("attack", Val::Null), ("dash", false.into()), ("run", false.into()), ("dashIn", false.into()), ("crouch", false.into()), ("goal", here.clone()), ("pace", Val::Null), ("intent", "mend".into()), ("mode", "mend".into())])
    };
    if m.get("state").is("wrap") {
        if now - m.get("since").num() >= ctx.get("wrapMs").num() {
            m.set("state", "idle".into());
            inc(m, "wraps");
            let r = js::max(m.get("retryAt").num(), now + AGAIN_MS);
            m.set("retryAt", Val::Num(r));
            return obj(&[("decision", still()), ("line", "wrap-done 2".into()), ("say", "wrapped a wound".into()), ("wrapping", false.into())]);
        }
        return obj(&[("decision", still()), ("line", Val::Null), ("say", "wrapping".into()), ("wrapping", true.into())]);
    }
    if !ctx.get("force").truthy() && dist < k.get("range").num() {
        m.set("state", "back".into());
        let s = if dist > 1e-6 { STEP / dist } else { 0.0 };
        let goal = Val::pair(js::max(-limit, js::min(limit, mm[0] + dx * s)), js::max(-limit - z_more, js::min(limit + z_more, mm[1] + dz * s)));
        let face = (mm[0] - pp[0]).jatan2(mm[1] - pp[1]);
        let dec = over(d, &[("attack", Val::Null), ("dash", false.into()), ("dashIn", false.into()), ("run", true.into()), ("goal", goal), ("face", Val::Num(face)), ("pace", Val::Null), ("intent", "mend".into()), ("mode", "mend".into())]);
        return obj(&[("decision", dec), ("line", Val::Null), ("say", "backing off to wrap".into()), ("wrapping", false.into())]);
    }
    m.set("state", "wrap".into());
    m.set("since", Val::Num(now));
    obj(&[("decision", still()), ("line", "wrap 2".into()), ("say", "wrapping".into()), ("wrapping", true.into())])
}
