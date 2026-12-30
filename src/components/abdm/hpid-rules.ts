/** NHA's rules for a new HPR ID (HPR-010). care_abdm_be checks the same. */
const USERNAME_RE = /^(?=(?:[^A-Za-z]*[A-Za-z]){4})[A-Za-z0-9.]{4,64}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PASSWORD_RULES = [/.{9}/, /[A-Z]/, /[a-z]/, /\d/, /[^A-Za-z0-9\s]/];

export type HpidForm = {
  username: string;
  email: string;
  password: string;
  confirm: string;
};

/** Field to locale key of its message. An empty field has no message, but still blocks the form. */
export function hpidProblems(form: HpidForm) {
  const problems: Partial<Record<keyof HpidForm, string>> = {};
  if (form.username && !USERNAME_RE.test(form.username))
    problems.username = "abdm_hpid_rule_username";
  if (form.email && !EMAIL_RE.test(form.email.trim()))
    problems.email = "abdm_hpid_rule_email";
  if (form.password && !PASSWORD_RULES.every((r) => r.test(form.password)))
    problems.password = "abdm_hpid_rule_password";
  if (form.confirm && form.confirm !== form.password)
    problems.confirm = "abdm_hpid_rule_confirm";
  return problems;
}
