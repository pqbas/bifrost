import { matches, wordsStartingWith, type SecretRule } from "../spans.js";

const privateKeyToItsEndOrTheEndOfTheText = matches(/-----BEGIN (?<label>[A-Z0-9 ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \k<label>-----|$)/);

export const googleSecretRules: readonly SecretRule[] = [wordsStartingWith(["ya29.", "1//", "GOCSPX-", "AIza"]), privateKeyToItsEndOrTheEndOfTheText];

export const googleSecretVariables: readonly string[] = ["GOOGLE_OAUTH_ACCESS_TOKEN", "GOOGLE_CREDENTIALS"];
