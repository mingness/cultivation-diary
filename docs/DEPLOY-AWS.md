# Deploying to AWS Lambda

The serverless deployment (D57, ARCHITECTURE.md §8.22): the API on **Lambda Web Functions**, the web app on S3, both behind
CloudFront, and the database at Neon. There are two environments, `dev` and `prod`, made from the same files in
[`infra/`](../infra/). The single-server deployment ([DEPLOY-EC2.md](DEPLOY-EC2.md)) is separate and unaffected.

**Not yet tried on AWS** (2026-12-28). The template passes a linter and the packages run locally; do `dev` first and go
through [the trial checklist](#4-the-trial-dev-only).

| File | What it is |
| --- | --- |
| `infra/bootstrap.yaml` | Once per AWS account and region: the bucket for packages, and GitHub's sign-in |
| `infra/deploy-roles.yaml` | Once per environment: what a deploy may do |
| `infra/app.yaml` | The environment itself |
| `infra/secrets.mjs` | Makes, sets and uses an environment's secrets |
| `infra/build.mjs`, `infra/smoke.mjs` | Build the packages; check that they start |
| `infra/deploy.sh` | Deploys; run by `.github/workflows/deploy.yml` or by hand |

You need the [AWS CLI](https://docs.aws.amazon.com/cli/) signed in as an administrator, and Node as in `.nvmrc`.

## 1. Region and database

Web Functions started in Virginia, Ohio, Oregon, Tokyo and Ireland. Neon's European regions are Frankfurt and London. Check
in the AWS console whether Lambda in Frankfurt (`eu-central-1`) now offers a Web Function; if so, use it, next to the
database. Otherwise use Ireland (`eu-west-1`). A Neon project's region can't be changed later.

In Neon, make **one project per environment**, so that dev's password can't open prod. From each project's connection details
you need two addresses: the **pooled** one (its host contains `-pooler`) and the **direct** one. In both, change
`sslmode=require` to `sslmode=verify-full`: the diary refuses anything less.

Access isn't limited by IP address, which needs Neon's Scale plan. So the password and the checked certificate protect the
database: keep Neon's long generated password, give it to nobody, and turn on two-factor sign-in for the Neon account.

## 2. Prepare the AWS account

```sh
export AWS_REGION=eu-west-1      # the region from step 1
aws cloudformation deploy --stack-name diary-bootstrap --template-file infra/bootstrap.yaml \
  --capabilities CAPABILITY_NAMED_IAM
aws cloudformation describe-stacks --stack-name diary-bootstrap --query 'Stacks[0].Outputs'
aws cloudformation deploy --stack-name diary-roles-dev --template-file infra/deploy-roles.yaml \
  --capabilities CAPABILITY_NAMED_IAM --parameter-overrides Stage=dev GitHubProviderArn=<from the output above>
```

If the account already has GitHub's sign-in provider, pass it to the first command as
`--parameter-overrides GitHubProviderArn=<its ARN>`.

## 3. Secrets, then the first deploy

```sh
npm ci
node infra/secrets.mjs dev init                      # makes the keys; never replaces one
node infra/secrets.mjs dev set DATABASE_URL          # the pooled address
node infra/secrets.mjs dev set DATABASE_DIRECT_URL   # the direct address
node infra/secrets.mjs dev set SMTP_URL              # optional, with MAIL_FROM: see DEPLOY-EC2.md section 7
node infra/build.mjs && infra/deploy.sh dev
```

**Keep a copy of `DIARY_KEYRING` and `PROFILE_KEYRING` offline**, apart from any database backup. Without them every diary and
profile is lost. They are under Parameter Store in the AWS console, `/diary/dev/`.

The first deploy takes several minutes, mostly CloudFront. It ends with the address. Then make the first administrator;
this runs on your computer, with the secrets in memory only:

```sh
npm run build -w shared && npm run build -w server
node infra/secrets.mjs dev run node server/dist/cli.js create-sysadmin <username>
```

The other commands (`set-password`, `reset-totp`, `test-email`) work the same way.

## 4. The trial (dev only)

Things only AWS can show. If one fails, stop and rethink before `prod`.

- [ ] The first visit after 15 idle minutes: how long until the page is usable? (Lambda and Neon both wake up.)
- [ ] Sign in with an emailed code. Does it arrive within a few seconds?
- [ ] Save an entry with two large photos, and a voice note. AWS doesn't document a request size limit for Web Functions.
- [ ] In the log group `/aws/lambda/web/diary-dev`, is `remoteAddress` your own public address? If not, `TRUST_PROXY_HOPS` in
      `infra/app.yaml` is wrong and all visitors share one set of sign-in limits.
- [ ] Leave a page open for an hour, then use it. Do any database errors appear in the log?
- [ ] Open the function's own address (Lambda console) in a browser: it must refuse.
- [ ] Try the installed app on a phone, including the update banner after a second deploy.
- [ ] After a week, compare Cost Explorer and Neon's usage page with the estimate: memory is billed while a copy is awake.

## 5. Deploying from GitHub

In the repository's settings, make the environments `dev` and `prod`. For `prod`, add **required reviewers** and allow only
the `main` branch and version tags. In each, set these variables (not secrets; none is sensitive):

| Variable | Value |
| --- | --- |
| `AWS_REGION` | e.g. `eu-west-1` |
| `AWS_DEPLOY_ROLE`, `CLOUDFORMATION_ROLE` | The outputs of the `diary-roles-…` stack |
| `DOMAIN`, `CERTIFICATE_ARN` | Optional: see below |
| `MAX_ENVIRONMENTS`, `RECITATION_ENABLED` | Optional: most copies at once (default 2; try 5 for prod), and the recitation page |

Then set the **repository** variable `AWS_DEPLOY` to `true`. From then on, dev is deployed whenever CI passes on `main`, and
prod by hand: Actions → Deploy to AWS → Run workflow.

## 6. Production

Repeat steps 1 to 3 with `prod` in place of `dev`. For your own domain name, request a certificate in ACM **in `us-east-1`**
(CloudFront needs it there), set both variables, deploy, and point the name at the `DistributionDomain` output.

Before real people use it: practise a restore in Neon, set its history window as long as the plan allows, and set an AWS
budget alert.

## Everyday tasks

| Task | How |
| --- | --- |
| Logs | CloudWatch: `/aws/lambda/web/diary-<stage>` and `/aws/lambda/diary-<stage>-jobs` |
| Change a secret | `node infra/secrets.mjs <stage> set <NAME>`, then deploy |
| See which are set | `node infra/secrets.mjs <stage> list` |
| Go back to an older version | Run the workflow from its tag, or check it out, build and deploy |
| Recover an account | `node infra/secrets.mjs <stage> run node server/dist/cli.js set-password <name>` |

Migrations run during each deploy, before the new version gets traffic. If they fail, nothing changes. For a short while the
**old version runs on the new schema**, and going back to an older version keeps the new schema. So a migration may only add; remove a
column in a later deploy, once no running version uses it.
