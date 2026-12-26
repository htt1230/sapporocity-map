const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs } = require('node:util')

const DEFAULT_AREA = 'takuhoku-7-2'

async function runReport(validator, validate, { areaFromPositionals = false } = {}) {
  let area = DEFAULT_AREA
  let positionals, inspect
  try {
    const args = parseArgs({ options: { 'inspect-error': { type: 'string' } }, allowPositionals: areaFromPositionals })
    positionals = args.positionals
    inspect = args.values['inspect-error']
    if (inspect === '') throw new Error('--inspect-error requires a nonempty ID')
    if (areaFromPositionals) {
      if (inspect === undefined ? positionals.length !== 2 : positionals.length > 2)
        throw new Error('Expected AREA_DIR OUTPUT_DIR or [AREA_DIR [OUTPUT_DIR]] --inspect-error ID')
      if (positionals[0]) area = path.basename(path.resolve(positionals[0]))
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
    return
  }

  const directory = path.resolve(process.env.VALIDATION_REPORT_DIR || path.join(os.tmpdir(), 'sapporocity-map-validation'))
  const reportPath = path.join(directory, area + '.' + validator + '.json')
  if (inspect) {
    try {
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
      const issue = report.issues.find(item => item.id === inspect)
      if (!issue) throw new Error('ID not found')
      console.log(JSON.stringify(issue, null, 2))
    } catch (error) {
      console.error(`Could not inspect ${inspect} in ${reportPath} (${error.code || error.message})`)
      process.exitCode = 1
    }
    return
  }

  const generated = {}, issues = [], metrics = {}
  const counts = { error: 0, warning: 0 }
  const byType = { error: {}, warning: {} }
  const add = (severity, type, details) => {
    const number = ++counts[severity]
    const id = severity + '-' + String(number).padStart(3, '0')
    byType[severity][type] = (byType[severity][type] ?? 0) + 1
    issues.push({ id, severity, type, details })
  }

  try {
    await validate({ generated, metrics, add }, positionals)
  } catch (error) {
    add('error', error.code === 'ERR_ASSERTION' ? 'assertion' : 'execution', {
      message: error.message,
      stack: error.stack,
      ...(error.stdout ? { stdout: error.stdout } : {}),
      ...(error.stderr ? { stderr: error.stderr } : {}),
    })
    process.exitCode = 1
  }

  const summary = { area, validator, generated, errors: counts.error, warnings: counts.warning, byType, report: reportPath }
  try {
    fs.mkdirSync(directory, { recursive: true })
    const temporary = reportPath + '.' + process.pid + '.tmp'
    fs.writeFileSync(temporary, JSON.stringify({ ...summary, metrics, issues }, null, 2) + '\n')
    fs.renameSync(temporary, reportPath)
  } catch (error) {
    console.error('Could not save validation report (' + (error.code || error.name) + ')')
    summary.report = null
    summary.errors++
    byType.error['report-write'] = 1
    process.exitCode = 1
  }
  console.log(JSON.stringify(summary))
}

module.exports = { runReport }

