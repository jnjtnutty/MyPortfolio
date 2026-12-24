// ==============================================================================
// Character palette
// ==============================================================================
//
// Colours for the stylized figure. The navy cap comes from the approved
// direction "B · Walkies" (SB-22). Skin, hair and clothes were matched to the
// founder's close front photo. That photo is in shade, so skin is a lifted
// version of the sampled tone and is the colour most likely to need tuning.
//
// Tomato (#F05A3C) is deliberately absent: B reserves it for "Say hi" and Email.

export const PALETTE = {
  skin: '#EBC0A8',
  lips: '#C27B6E', // no cheek blush: the photos do not show any
  hair: '#3A2A25', // dark brown, sampled from the front photo
  eye: '#1E1614',
  eyeHighlight: '#FFFFFF',
  cap: '#1C2B4A', // approved navy, plain, no logo
  hoodie: '#A9AEB4', // heather grey zip hoodie
  hoodieRib: '#959AA1',
  zip: '#6F757C',
  trousers: '#202328', // loose black trousers
  shoe: '#ECE6DA', // light sneakers
  sole: '#FBF8F2',

  // Not part of the model, used by the preview and the toon pass.
  ink: '#18202F',
  backdrop: '#F6EFE3', // B cream
};
