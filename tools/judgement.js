// Takes out of a text from others what nobody can know from a code: that the car still drives
// or brakes well, or that a fault does no harm. The driver decides that, together with an expert.
const SAYS = '(?:\\bdrive?able\\b|drives? (?:on )?normally|normally driv|keeps? driv|still driv|effect on driving|harmless|no (?:danger|risk)\\b|can be ignored'
  + '|\\bbrak(?:e|es|ing) (?:still |usually |normally |itself )?(?:remains?|works?|continues?)|safety-critical|cause for concern)';
const JUDGES = new RegExp(SAYS, 'i');
const BEFORE = new RegExp(`^[^,;]*${SAYS}[^,;]*, (?:but|although|though|yet) `, 'i'); // "The car drives normally, but …"
const AFTER = new RegExp(`(?:,|;| –)? (?:while|but|whereas|although|though|yet) (?:(?!, (?:but|while) ).)*?${SAYS}[^.;]*`, 'i'); // "… while braking remains"

const withoutJudgement = (text) => text.split(/(?<=[.!?])\s+/).map((sentence) => {
  if (!JUDGES.test(sentence)) return sentence;
  const rest = sentence.replace(BEFORE, '').replace(AFTER, '');
  if (JUDGES.test(rest) || rest.length < 25) return null;
  return rest[0].toUpperCase() + rest.slice(1);
}).filter(Boolean).join(' ');

export { JUDGES, withoutJudgement };
