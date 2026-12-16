import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Hand JSON to a Python test script through a file. A stdin pipe occasionally never reported end of
// file to Python under the test runner and hung the whole suite; a file cannot, and the timeout turns
// any other stall into a failure instead of a hang.
export function pythonWithInput(args, value, {timeout = 240_000} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forlink-test-'))
  const file = path.join(dir, 'input.json')
  try {
    fs.writeFileSync(file, JSON.stringify(value))
    return execFileSync('python3', args, {encoding: 'utf8', maxBuffer: 16 << 20, timeout, killSignal: 'SIGKILL',
      stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, FORLINK_TEST_INPUT: file}})
  } finally {
    fs.rmSync(dir, {recursive: true, force: true})
  }
}
