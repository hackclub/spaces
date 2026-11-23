# Security

Spaces runs code for teenagers, so we take reports seriously and thank everyone who sends one.

## Reporting a vulnerability

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**, or go straight to <https://github.com/hackclub/spaces/security/advisories/new>.

Please don't open a public issue, pull request or discussion for a vulnerability, and don't post it anywhere else until it's fixed.

Include:

- what the problem is and what an attacker could do with it;
- steps to reproduce it, or a proof of concept;
- the affected URL, endpoint or file, if you know it.

We'll reply on the report, keep you updated while we fix it, and credit you in the advisory if you'd like.

## Scope

In scope:

- the website and API at `spaces.hackclub.com` and the playground at `spaces-playground.hackclub.dev`;
- the code in this repository, including the space images and the login servers that run inside spaces;
- anything that lets one person reach another person's space, files, account or tokens.

Out of scope:

- other Hack Club services such as Hack Club Auth or Hackatime (report those to their own projects);
- denial of service, spam and social engineering;
- what someone does inside their own space that only affects that space.

## Testing

Only test against your own account and your own spaces. Don't access, change or delete other people's data, and stop as soon as you've shown the problem.
