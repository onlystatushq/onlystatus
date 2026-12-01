# Reporting Security Issues

The OnlyStatus maintainers take security bugs seriously. We appreciate your efforts to responsibly disclose your findings, and will make every effort to acknowledge your contributions.

To report a security issue, please open a [GitHub issue](https://github.com/onlystatushq/onlystatus/issues) with the label "security".

## Please do the following

- Do not run automated scanners on production instances without permission. Set up your own local instance for testing.
- Do not take advantage of the vulnerability or problem you have discovered, for example by downloading more data than necessary to demonstrate the vulnerability or deleting or modifying other people's data.
- Do not reveal the problem to others until it has been resolved.
- Do not use attacks on physical security, social engineering, distributed denial of service, spam or applications of third parties.
- Provide sufficient information to reproduce the problem, so we can resolve it as quickly as possible. Usually, the IP address or the URL of the affected system and a description of the vulnerability will be sufficient, but complex vulnerabilities may require further explanation.

## What we promise

- We will respond to your report within 5 business days with our evaluation of the report and an expected resolution date.
- If you have followed the instructions above, we will not take any legal action against you in regard to the report.
- We will handle your report with strict confidentiality, and not pass on your personal details to third parties without your permission.
- We will keep you informed of the progress towards resolving the problem.
- In the public information concerning the problem reported, we will give your name as the discoverer of the problem (unless you desire otherwise).
- We strive to resolve all problems as quickly as possible, and we would like to play an active role in the ultimate publication on the problem after it is resolved.

## Running OnlyStatus on the internet

If you expose a status page publicly, follow [Exposing a Status Page to the Internet](docs/DEPLOYMENT.md#exposing-a-status-page-to-the-internet) in the deployment guide: host header requirements for the reverse proxy, limiting which pages an instance serves, keeping the dashboard and API off the public listener, and container hardening.
