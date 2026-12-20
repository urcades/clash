//! A fragment burst can revisit the debris limit many times. Cache only
//! the committed count, never the choices of what can be evicted.
use crate::schema::{ArenaRead, BodyId, Kind, PieceRow};
use fold3::schema::{Change, Subscription};

pub(super) fn counts(p: &PieceRow) -> bool {
    p.kind == Kind::Piece && !crate::gear::is_parked(p)
}

pub(super) struct Count {
    active: usize,
    updates: Subscription<(BodyId, Change<PieceRow>)>,
}

impl Count {
    // The initial scan and subscription share the writer lock. 'made'
    // and this strike's evictions only enter the count if they commit.
    pub(super) fn new(r: &ArenaRead<'_>, active: usize) -> Self {
        Self { active, updates: r.pieces.subscribe() }
    }

    pub(super) fn refresh(&mut self) -> Option<usize> {
        while let Some(commit) = self.updates.try_recv().ok()? {
            for (_, change) in commit.changes {
                if change.before().is_some_and(counts) {
                    self.active = self.active.checked_sub(1)?;
                }
                if change.after().is_some_and(counts) {
                    self.active += 1;
                }
            }
        }
        Some(self.active)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{self, FIRST_PIECE};
    use crate::strike::{limit_pieces, limit_pieces_with_count};

    #[test]
    fn fragment_limits_match_full_scans_across_commits() {
        fn run(cached: bool) -> Vec<Vec<BodyId>> {
            let db = schema::memory();
            let mut slot = None;
            let id = FIRST_PIECE;
            let mut step = |max, spared: &[BodyId], made, add: Option<BodyId>| {
                db.write(|tx| {
                    if let Some(i) = add {
                        tx.pieces.upsert(i, PieceRow {
                            kind: Kind::Piece, origin: crate::bodies::CLONE,
                            born_ms: i.into(), item: String::new(), frozen: vec![],
                            vel: [0; 6], at: [0; 7], rested: i != id,
                        })?;
                    }
                    if cached {
                        limit_pieces_with_count(tx, max, spared, made, Some(&mut slot))
                    } else {
                        limit_pieces(tx, max, spared, made)
                    }
                }).unwrap()
            };
            let mut result = vec![step(2, &[], 1, Some(id)), step(2, &[], 1, Some(id + 1))];
            // An interleaved transaction parks a part and adds a corpse.
            let park = |y| db.write(|tx| {
                let mut row = tx.pieces.get(&id)?.unwrap();
                row.at[1] = y;
                tx.pieces.upsert(id + 3, PieceRow { kind: Kind::Body, ..row.clone() })?;
                tx.pieces.upsert(id, row)
            }).unwrap();
            park(crate::gear::PARKED_Y);
            result.push(step(2, &[], 1, Some(id + 2)));
            park(0);
            // Excess spared debris must still be evicted on a later miss.
            result.push(step(2, &[id, id + 1, id + 2], 0, None));
            result.push(step(2, &[], 0, None));
            result.push(step(2, &[], 0, None));
            result.push(step(1, &[], 0, None));
            result
        }
        let baseline = run(false);
        assert_eq!(baseline[4], vec![FIRST_PIECE + 1]);
        assert_eq!(baseline[6], vec![FIRST_PIECE + 2]);
        assert_eq!(run(true), baseline);
    }
}
