# Website UI production release

- Date: 2026-12-26 Beijing time
- Repository: `fjsfry/seekoffer-v1`
- Source directory: `seekoffer-site`
- Branch: `codex/site-architecture`
- Vercel project: `seekoffer-v1`
- Deployment: `dpl_2cKE5cngA4Mbq95tBBf8gK1CM5xa`
- Production URL: `https://www.seekoffer.com.cn`
- Deployment state: `READY`

## Verified before deployment

- `npm run build` completed successfully.
- Next.js generated 568 pages.
- Web export produced 567 HTML files.
- Web build isolation passed.
- The release package verifier passed.

## Verified after deployment

- `/` returned HTTP 200 and rendered the new home title `保研申请，每一步都有数`.
- `/notices/` returned HTTP 200.
- `/pro/` returned HTTP 200 and follows the current purchase pause redirect policy.
- `/admin/login/` returned HTTP 200.
- `/resources/xunlu-autofill/` returned HTTP 200.
- `https://migration.seekoffer.com.cn/health` returned HTTP 200 with production D1 and `fillSessionWritesEnabled=true`.
- `https://migration.seekoffer.com.cn/v1/billing/plans` returned HTTP 200 with purchases paused and free fill limit 3.
- The current Baoyan ZIP returned HTTP 200 and 357684 bytes.

This commit records the working tree used for the deployment. The working tree contained historical local changes before release and was not reset or cleaned during the release.
