//! A per-connection allowance for messages that may come often (`paint`,
//! `stance`): at most so many in each one-second window.

use std::time::{Duration, Instant};

/// At most `max` messages in each one-second window, the window starting
/// at the first message after the last one ended. The caller passes the
/// time, so tests need no clock.
#[derive(Debug)]
pub struct Rate {
    max: u32,
    since: Option<Instant>,
    used: u32,
}

impl Rate {
    /// `max` messages a second.
    pub fn per_second(max: u32) -> Rate {
        Rate {
            max,
            since: None,
            used: 0,
        }
    }

    /// May a message sent at `now` go through? Counts it if so.
    pub fn allow(&mut self, now: Instant) -> bool {
        match self.since {
            Some(since) if now.saturating_duration_since(since) < Duration::from_secs(1) => {}
            _ => {
                self.since = Some(now);
                self.used = 0;
            }
        }
        if self.used >= self.max {
            return false;
        }
        self.used += 1;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{bodies, paint};

    fn ms(t: Instant, n: u64) -> Instant {
        t + Duration::from_millis(n)
    }

    /// 20 `paint` messages a second; the 21st in the same second is
    /// refused, and a new second brings a new allowance.
    #[test]
    fn too_many_messages_are_refused() {
        let t0 = Instant::now();
        let mut rate = Rate::per_second(paint::MAX_PER_SECOND);
        for i in 0..paint::MAX_PER_SECOND {
            assert!(rate.allow(ms(t0, u64::from(i) * 10)), "{i}");
        }
        assert!(!rate.allow(ms(t0, 500)));
        assert!(!rate.allow(ms(t0, 999)));
        let t1 = ms(t0, 1000);
        for i in 0..paint::MAX_PER_SECOND {
            assert!(rate.allow(ms(t1, u64::from(i))), "{i}");
        }
        assert!(!rate.allow(ms(t1, 900)));
    }

    /// 4 `swap` messages a second; the fifth waits for the next window.
    #[test]
    fn four_swaps_a_second() {
        let t0 = Instant::now();
        let mut rate = Rate::per_second(crate::rack::SWAPS_PER_SECOND);
        for at in [0, 250, 500, 999] {
            assert!(rate.allow(ms(t0, at)), "{at}");
        }
        assert!(!rate.allow(ms(t0, 999)));
        assert!(rate.allow(ms(t0, 1000)));
    }

    /// 5 `stance` messages a second, however they are spread over it.
    #[test]
    fn five_stances_a_second() {
        let t0 = Instant::now();
        let mut rate = Rate::per_second(bodies::STANCES_PER_SECOND);
        for at in [0, 1, 300, 600, 999] {
            assert!(rate.allow(ms(t0, at)), "{at}");
        }
        assert!(!rate.allow(ms(t0, 999)));
        // the window runs from the first message: at 1000 ms a new one
        assert!(rate.allow(ms(t0, 1000)));
        // a refused message does not open a new window
        let mut rate = Rate::per_second(1);
        assert!(rate.allow(t0));
        assert!(!rate.allow(ms(t0, 900)));
        assert!(rate.allow(ms(t0, 1001)));
    }
}
