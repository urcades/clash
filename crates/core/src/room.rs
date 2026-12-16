//! The room the clone keeps to (`Feet.inside`, `Feet.keep`): inside its
//! walls by WALL_KEEP and off the racks' walls. The page gives its figures
//! (`Feet.roomOf()`: the half-width, the racks' span along their walls and
//! the rack wall's z).

pub const RACK_KEEP: f64 = 1.5;

#[derive(Clone, Copy)]
pub struct Room {
    pub r: f64,
    pub x0: f64,
    pub x1: f64,
    pub wz: f64,
    /// (the gun range) how much farther a long place reaches along z
    pub z_more: f64,
}

impl Room {
    pub fn inside(&self, p: [f64; 2]) -> bool {
        if p[0].abs() > self.r || p[1].abs() > self.r + self.z_more {
            return false;
        }
        !(p[0] >= self.x0 && p[0] <= self.x1 && (p[1] < self.wz + RACK_KEEP || p[1] > -self.wz - RACK_KEEP))
    }
    /// `p` brought inside: into the room, then off the rack
    pub fn keep(&self, p: [f64; 2]) -> [f64; 2] {
        let (r, rz) = (self.r, self.r + self.z_more);
        let mut q = [crate::js::max(-r, crate::js::min(r, p[0])), crate::js::max(-rz, crate::js::min(rz, p[1]))];
        if q[0] >= self.x0 && q[0] <= self.x1 && q[1] < self.wz + RACK_KEEP {
            q[1] = self.wz + RACK_KEEP;
        }
        if q[0] >= self.x0 && q[0] <= self.x1 && q[1] > -self.wz - RACK_KEEP {
            q[1] = -self.wz - RACK_KEEP;
        }
        q
    }
}
