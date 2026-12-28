// Display-space colour grade for the lightmap fallback layer (projection.js).
//
// The fallback is only drawn where the Cycles render has no pixels for a
// surface (behind a bunk, under a bed, during the camera move to the TV). These
// numbers make it sit in the render's grade instead of standing out: both
// layers were captured at the rest view and compared pixel for pixel on each
// material, giving out = lift + gain * bake. The bake crushes shadows and is
// noisier than the render; gains below 1 also quieten its noise.
//
// Materials with too few visible pixels to fit use GLOBAL_CURVE
// (c0 + c1 x + c2 x², fitted over the whole room).

export const GLOBAL_CURVE = {
  c0: [0.0946, 0.1004, 0.1203],
  c1: [0.9795, 1.0057, 0.8348],
  c2: [-0.0402, -0.1238, 0.0835],
};

export const MATERIAL_GRADES = {
  SGD_Mat_Ceramic: { lift: [0.2066, 0.2044, 0.2080], gain: [0.7673, 0.7594, 0.7430] },
  SGD_Mat_WallTeal: { lift: [0.0324, 0.0930, 0.1000], gain: [0.7730, 0.8088, 0.7893] },
  SGD_Mat_Frame: { lift: [0.0488, 0.0470, 0.0393], gain: [1.6000, 1.6000, 1.5298] },
  SGD_Mat_Console: { lift: [0.0437, 0.0444, 0.0525], gain: [0.8865, 0.8448, 0.7671] },
  SGD_Mat_Concrete: { lift: [0.1071, 0.1073, 0.1177], gain: [0.7736, 0.7722, 0.7810] },
  SGD_Mat_Plinth: { lift: [0.1247, 0.1288, 0.1515], gain: [1.0000, 1.0000, 1.0000] },
  SGD_Mat_Linen: { lift: [0.2888, 0.2759, 0.2679], gain: [0.6979, 0.7100, 0.7155] },
  SGD_Mat_Bezel: { lift: [0.0546, 0.0494, 0.0379], gain: [1.0000, 1.0000, 1.0000] },
  SGD_Mat_Display: { lift: [0.0243, -0.0048, -0.0396], gain: [1.0000, 1.0000, 1.0000] },
  SGD_Mat_Mattress: { lift: [0.1958, 0.1883, 0.1882], gain: [0.7936, 0.7952, 0.7811] },
};
