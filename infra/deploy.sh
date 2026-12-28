#!/usr/bin/env bash
# Deploys one environment from what infra/build.mjs built (docs/DEPLOY-AWS.md). The GitHub workflow runs this; by hand:
#   node infra/build.mjs && AWS_REGION=eu-west-1 infra/deploy.sh dev
# Optional settings come from the environment: DOMAIN, CERTIFICATE_ARN, MAX_ENVIRONMENTS, RECITATION_ENABLED.
# CLOUDFORMATION_ROLE is the role CloudFormation works as; empty uses your own rights.
set -euo pipefail

stage=${1:-}
case "$stage" in
  dev | prod) ;;
  *)
    echo 'Usage: infra/deploy.sh dev|prod' >&2
    exit 1
    ;;
esac
: "${AWS_REGION:?Set AWS_REGION, e.g. eu-west-1}"
export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION"

cd "$(dirname "$0")"
for file in web.zip jobs.zip site/index.html; do
  [ -e "dist/$file" ] || { echo "infra/dist/$file is missing: run node infra/build.mjs" >&2; exit 1; }
done
[ -d dist/web/node_modules/@node-rs/argon2-linux-arm64-gnu ] ||
  { echo 'infra/dist was built for another processor: run node infra/build.mjs' >&2; exit 1; }

account=$(aws sts get-caller-identity --query Account --output text)
artifacts="diary-artifacts-$account-$AWS_REGION"
site="diary-site-$stage-$account-$AWS_REGION"
stack="diary-$stage"
release="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)"

echo "Deploying $release to $stack in $AWS_REGION"
aws s3 cp --only-show-errors dist/web.zip "s3://$artifacts/$stage/$release/web.zip"
aws s3 cp --only-show-errors dist/jobs.zip "s3://$artifacts/$stage/$release/jobs.zip"

parameters=("Stage=$stage" "Release=$release" "Domain=${DOMAIN:-}" "CertificateArn=${CERTIFICATE_ARN:-}"
  "Recitation=${RECITATION_ENABLED:-false}")
[ -z "${MAX_ENVIRONMENTS:-}" ] || parameters+=("MaxEnvironments=$MAX_ENVIRONMENTS")
role=()
[ -z "${CLOUDFORMATION_ROLE:-}" ] || role=(--role-arn "$CLOUDFORMATION_ROLE")

# Migrations run inside this step; if anything fails, CloudFormation goes back to the previous version.
if ! aws cloudformation deploy --stack-name "$stack" --template-file app.yaml \
  --capabilities CAPABILITY_NAMED_IAM --parameter-overrides "${parameters[@]}" "${role[@]}"; then
  aws cloudformation describe-stack-events --stack-name "$stack" --max-items 60 --output text \
    --query "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]" >&2 || true
  exit 1
fi

# The API first, then the app that may need it. Named files before the pages that ask for them; old ones stay, for
# anyone with the previous page still open.
aws s3 cp --only-show-errors --recursive dist/site/assets "s3://$site/assets" \
  --cache-control 'public, max-age=31536000, immutable'
aws s3 cp --only-show-errors --recursive dist/site "s3://$site" --cache-control no-cache \
  --exclude 'assets/*' --exclude index.html --exclude sw.js --exclude manifest.webmanifest
aws s3 cp --only-show-errors dist/site/manifest.webmanifest "s3://$site/manifest.webmanifest" \
  --cache-control no-cache --content-type application/manifest+json
aws s3 cp --only-show-errors dist/site/index.html "s3://$site/index.html" --cache-control no-cache
aws s3 cp --only-show-errors dist/site/sw.js "s3://$site/sw.js" --cache-control no-cache

address=$(aws cloudformation describe-stacks --stack-name "$stack" --output text \
  --query "Stacks[0].Outputs[?OutputKey=='Address'].OutputValue")

# A CAPTCHA needs the server, its secrets and the database.
for attempt in 1 2 3 4 5 6; do
  if curl -fsS --max-time 30 "https://$address/api/auth/captcha" >/dev/null &&
    curl -fsS --max-time 30 "https://$address/" >/dev/null; then
    echo "Live at https://$address"
    exit 0
  fi
  [ "$attempt" = 6 ] || sleep 10
done
echo "Deployed, but https://$address doesn't answer. See the logs in CloudWatch: /aws/lambda/web/diary-$stage" >&2
exit 1
