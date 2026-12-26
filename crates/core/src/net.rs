//! Wire format for the fast, lossy channel. Little-endian, no allocations on
//! read, every length checked: these bytes come from strangers.
use crate::sim::Input;
use rapier3d::prelude::{Rotation, Vector};

/// First byte of what a player sends: their latest inputs.
pub const INPUT: u8 = 1;
/// First byte of what the host sends: a snapshot of the realm.
pub const SNAPSHOT: u8 = 2;
/// Each input packet repeats recent inputs, so a lost packet costs nothing.
pub const REDUNDANCY: usize = 10;
/// Nothing in a realm is this far away or this fast.
const FAR: f32 = 10_000.0;

/// Puts a packet together, one number after the other.
pub struct Writer(pub Vec<u8>);
impl Writer {
    /// One byte.
    pub fn u8(&mut self, v: u8) {
        self.0.push(v)
    }
    /// Two bytes, never negative.
    pub fn u16(&mut self, v: u16) {
        self.0.extend(v.to_le_bytes())
    }
    /// Two bytes.
    pub fn i16(&mut self, v: i16) {
        self.0.extend(v.to_le_bytes())
    }
    /// Four bytes, never negative.
    pub fn u32(&mut self, v: u32) {
        self.0.extend(v.to_le_bytes())
    }
    /// Four bytes, exact.
    pub fn f32(&mut self, v: f32) {
        self.0.extend(v.to_le_bytes())
    }
    /// A place or a speed: twelve bytes, exact.
    pub fn vec(&mut self, v: Vector) {
        self.f32(v.x);
        self.f32(v.y);
        self.f32(v.z)
    }
    /// A rotation: eight bytes, good to a hundredth of a degree.
    pub fn quat(&mut self, q: Rotation) {
        for v in [q.x, q.y, q.z, q.w] {
            self.i16((v.clamp(-1.0, 1.0) * 32767.0) as i16)
        }
    }
}

/// Takes a packet apart again. Every method gives None when the bytes run out
/// or make no sense.
pub struct Reader<'a>(pub &'a [u8]);
impl Reader<'_> {
    fn take<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>()?;
        self.0 = rest;
        Some(*head)
    }
    /// One byte.
    pub fn u8(&mut self) -> Option<u8> {
        self.take::<1>().map(|b| b[0])
    }
    /// Two bytes, never negative.
    pub fn u16(&mut self) -> Option<u16> {
        self.take().map(u16::from_le_bytes)
    }
    /// Two bytes.
    pub fn i16(&mut self) -> Option<i16> {
        self.take().map(i16::from_le_bytes)
    }
    /// Four bytes, never negative.
    pub fn u32(&mut self) -> Option<u32> {
        self.take().map(u32::from_le_bytes)
    }
    /// Four bytes. NaN and infinity are refused.
    pub fn f32(&mut self) -> Option<f32> {
        self.take().map(f32::from_le_bytes).filter(|v| v.is_finite())
    }
    /// A place or a speed. Absurd ones are cut down: at a speed of kilometres per
    /// step, the search for something to bump into would never end.
    pub fn vec(&mut self) -> Option<Vector> {
        let v = Vector::new(self.f32()?, self.f32()?, self.f32()?);
        Some(v.clamp(Vector::splat(-FAR), Vector::splat(FAR)))
    }
    /// A rotation. All zeros is not one.
    pub fn quat(&mut self) -> Option<Rotation> {
        let mut q = [0.0; 4];
        for v in &mut q {
            *v = self.i16()? as f32 / 32767.0
        }
        let q = Rotation::from_xyzw(q[0], q[1], q[2], q[3]);
        (q.length_squared() > 0.1).then(|| q.normalize())
    }
}

/// Packs the last [`REDUNDANCY`] of these inputs, oldest first.
pub fn write_inputs(recent: &[Input]) -> Vec<u8> {
    let recent = &recent[recent.len().saturating_sub(REDUNDANCY)..];
    let mut w = Writer(Vec::with_capacity(2 + recent.len() * 9));
    w.u8(INPUT);
    w.u8(recent.len() as u8);
    for i in recent {
        w.u32(i.seq);
        w.u8(i.x as u8);
        w.u8(i.z as u8);
        w.i16(i.yaw);
        w.u8(i.buttons);
    }
    w.0
}

/// Unpacks what [`write_inputs`] made. None when it is broken.
pub fn read_inputs(bytes: &[u8]) -> Option<Vec<Input>> {
    let mut r = Reader(bytes);
    if r.u8()? != INPUT {
        return None;
    }
    let n = r.u8()? as usize;
    if n > REDUNDANCY {
        return None;
    }
    (0..n)
        .map(|_| Some(Input { seq: r.u32()?, x: r.u8()? as i8, z: r.u8()? as i8, yaw: r.i16()?, buttons: r.u8()? }))
        .collect()
}
