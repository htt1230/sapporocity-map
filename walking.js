// Walking dynamics use metres and seconds. The terrain sampler is supplied by
// the viewer so the same logic works on kerbs, ramps and the road continuation.
const gravity = 9.81
const eyeHeight = 1.65
const minimumStep = 0.018
const lowStep = 0.06
const highStep = 0.15
const probeDistance = 0.12
const heightProbe = 0.35
const encounterDistance = 0.46
const fallDuration = 1.35
const slideDuration = 0.42

const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
function smooth(t) {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

// A positive height difference is an ascent, a negative one a descent.
export function tripProbability(heightDifference) {
  const height = Math.abs(heightDifference)
  if (height < minimumStep) return 0
  const factor = clamp((height - lowStep) / (highStep - lowStep), 0, 1)
  return heightDifference > 0 ? 0.2 + 0.6 * factor : 0.2 * factor
}

export class WalkingMotion {
  constructor(random = Math.random) {
    this.random = random
  }
  reset(x, z, floor) {
    this.x = x
    this.z = z
    this.y = floor(x, z)
    this.velocityY = 0
    this.grounded = true
    this.fallTime = null
    this.slideVelocityX = 0
    this.slideVelocityZ = 0
    this.stepEncounter = null
  }

  update(dt, velocityX, velocityZ, jump, floor, bounds) {
    if (this.fallTime !== null) {
      const before = Math.min(this.fallTime, slideDuration)
      this.fallTime += dt
      const after = Math.min(this.fallTime, slideDuration)
      // Integrate a linear loss of speed so the slide covers the same distance at any frame rate.
      const slide = (after - before) * (1 - (before + after) / (2 * slideDuration))
      if (slide > 0) {
        const x = clamp(this.x + this.slideVelocityX * slide, bounds.minX, bounds.maxX)
        const z = clamp(this.z + this.slideVelocityZ * slide, bounds.minZ, bounds.maxZ)
        if (!bounds.blocked?.(x,this.z)) this.x = x
        if (!bounds.blocked?.(this.x,z)) this.z = z
        this.y = floor(this.x, this.z)
      }
      if (this.fallTime >= fallDuration) this.fallTime = null
      return
    }

    if (jump && this.grounded) {
      this.velocityY = 3.65
      this.grounded = false
      this.stepEncounter = null
    }
    const moveSpeed = Math.hypot(velocityX, velocityZ)

    // Small substeps avoid tunnelling through the high face of a curb.
    const steps = Math.max(1, Math.ceil(dt / 0.025), Math.ceil(moveSpeed * dt / probeDistance))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      const ground = floor(this.x, this.z)
      let nextX = clamp(this.x + velocityX * h, bounds.minX, bounds.maxX)
      let nextZ = clamp(this.z + velocityZ * h, bounds.minZ, bounds.maxZ)
      if (bounds.blocked?.(nextX,this.z)) nextX = this.x
      if (bounds.blocked?.(nextX,nextZ)) nextZ = this.z
      const nextGround = floor(nextX, nextZ)
      if (this.grounded) {
        if (moveSpeed > 0) {
          const toeX = clamp(this.x + velocityX / moveSpeed * probeDistance, bounds.minX, bounds.maxX)
          const toeZ = clamp(this.z + velocityZ / moveSpeed * probeDistance, bounds.minZ, bounds.maxZ)
          const toeGround = floor(toeX, toeZ)
          // Keep a single decision while approaching and crossing the same
          // edge, including during the recovery animation. A retreat permits a new attempt.
          const encounter = this.stepEncounter
          if (encounter) {
            const dx = this.x - encounter.x
            const dz = this.z - encounter.z
            if (Math.hypot(dx, dz) >= encounterDistance ||
                dx * encounter.dirX + dz * encounter.dirZ <= -0.12) {
              this.stepEncounter = null
            }
          }
          const toeDelta = toeGround - ground
          const nextDelta = nextGround - ground
          const localDelta = Math.abs(toeDelta) >= Math.abs(nextDelta) ? toeDelta : nextDelta
          if (!this.stepEncounter && Math.abs(localDelta) >= minimumStep) {
            const dirX = velocityX / moveSpeed
            const dirZ = velocityZ / moveSpeed
            const farX = clamp(this.x + dirX * heightProbe, bounds.minX, bounds.maxX)
            const farZ = clamp(this.z + dirZ * heightProbe, bounds.minZ, bounds.maxZ)
            const sign = Math.sign(localDelta)
            // The curb face may enter the toe probe gradually. Measure beyond
            // the bevel to estimate the full rise or drop before drawing.
            const farDelta = floor(farX, farZ) - ground
            const height = sign * Math.max(Math.abs(localDelta), sign * farDelta)
            const probability = tripProbability(height)
            this.stepEncounter = { x: this.x, z: this.z, dirX, dirZ }
            if (probability > 0 && this.random() < probability) {
              this.fallTime = 0
              this.slideVelocityX = velocityX
              this.slideVelocityZ = velocityZ
              return
            }
          }
        }
        this.x = nextX
        this.z = nextZ
        this.y = nextGround
        continue
      }

      const nextY = this.y + this.velocityY * h - gravity * h * h / 2
      this.velocityY -= gravity * h
      // A jump clears a curb only when the feet are above its upper surface.
      if (nextGround <= Math.max(this.y, nextY) + 0.012) {
        this.x = nextX
        this.z = nextZ
      }
      const landing = floor(this.x, this.z)
      this.y = nextY
      if (this.velocityY <= 0 && this.y <= landing) {
        this.y = landing
        this.velocityY = 0
        this.grounded = true
      }
    }
  }

  get pose() {
    const time = this.fallTime
    const fallen = time === null ? 0 : smooth(time / 0.32) * (1 - smooth((time - 0.78) / 0.57))
    return {
      x: this.x,
      y: this.y + eyeHeight - 1.25 * fallen,
      z: this.z,
      pitch: -0.62 * fallen,
      roll: 0.52 * fallen,
      fallen: time !== null,
      grounded: this.grounded,
    }
  }
}
