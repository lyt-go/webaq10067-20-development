import { decodeBase64Url, encodeBase64Url, nowIso, randomToken } from './store'
import type { HandoffApplication, HandoffPackage } from './types'

/** 把一份已发布的交接申请（含冻结证据）打包为可跨浏览器传递的只读交接包。 */
export function buildHandoffPackage(share: HandoffApplication, clock?: () => string): HandoffPackage {
  return {
    kind: 'perf-handoff-package',
    schema: 1,
    packageId: `PKG-${randomToken(6)}`,
    createdAt: nowIso(clock),
    share: JSON.parse(JSON.stringify(share)) as HandoffApplication,
  }
}

export function encodePackage(pkg: HandoffPackage): string {
  return encodeBase64Url(JSON.stringify(pkg))
}

/** 解析并校验交接包；任何结构异常都抛出带稳定错误码的错误。 */
export function decodePackage(encoded: string): HandoffPackage {
  let json: string
  try {
    json = decodeBase64Url(encoded.trim())
  } catch {
    throw new PackageError('PACKAGE_INVALID', '交接包编码无法解析，请确认链接或文件完整')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new PackageError('PACKAGE_INVALID', '交接包内容不是有效的交接数据')
  }
  const pkg = parsed as Partial<HandoffPackage>
  if (!pkg || pkg.kind !== 'perf-handoff-package' || pkg.schema !== 1 || !pkg.share) {
    throw new PackageError('PACKAGE_INVALID', '交接包缺少观测交接标识或申请内容')
  }
  const share = pkg.share as HandoffApplication
  if (!share.shareId || !share.evidence || !Array.isArray(share.evidence.resources)) {
    throw new PackageError('PACKAGE_INVALID', '交接包缺少发布时获准的证据快照')
  }
  return pkg as HandoffPackage
}

export class PackageError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'PackageError'
    this.code = code
  }
}
