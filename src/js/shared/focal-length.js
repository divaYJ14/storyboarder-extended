// Focal length in mm from the vertical fov of a scene camera - the one computation for every display.
//
// Source of truth is the Shot Generator's camera inspector ("Lens", upstream): its lens buttons and
// the [ ] keys set the fov with THREE.PerspectiveCamera(fov, 2.348927875243665).setFocalLength(mm),
// so a camera set to "35 mm" has fov ~24. Reading it back with the same camera gives 35 again.
// The board aspect plays no part (with it, 35 mm would read as ~46 mm on a 16:9 board).
// three.js: filmGauge 35, filmHeight = filmGauge / max(aspect, 1), focal = 0.5 * filmHeight / tan(fov / 2).
const LENS_ASPECT = 2.348927875243665
const FILM_HEIGHT = 35 / LENS_ASPECT
const DEG = Math.PI / 180

const focalLengthExact = fov => 0.5 * FILM_HEIGHT / Math.tan(0.5 * fov * DEG)
const focalLengthMm = fov => Math.round(focalLengthExact(fov))
const fovForFocalLength = mm => 2 * Math.atan(0.5 * FILM_HEIGHT / mm) / DEG

module.exports = { LENS_ASPECT, focalLengthMm, focalLengthExact, fovForFocalLength }
