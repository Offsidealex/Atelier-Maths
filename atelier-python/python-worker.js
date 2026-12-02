const runtimeUrl = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let runtime;
let remainingOutput;
const send = (type, text) => postMessage({type, text});
function stream(type, text) {
  if (remainingOutput <= 0) return;
  const line = (text + '\n').slice(0, remainingOutput);
  remainingOutput -= line.length;
  send(type, line);
}
self.onmessage = async ({data}) => {
  try {
    if (!runtime) {
      importScripts(runtimeUrl + 'pyodide.js');
      runtime = await loadPyodide({indexURL: runtimeUrl});
    }
  } catch {
    postMessage({type: 'startup-error'});
    return;
  }
  postMessage({type: 'ready'});
  remainingOutput = 50000;
  runtime.setStdout({batched: text => stream('stdout', text)});
  runtime.setStderr({batched: text => stream('stderr', text)});
  const lines = data.inputs === '' ? [] : data.inputs.split('\n');
  runtime.setStdin({stdin: () => lines.shift() ?? null, isatty: false});
  let failed = false;
  const namespace = runtime.toPy(new Map([['__name__', '__main__']]));
  try {
    await runtime.loadPackagesFromImports(data.code);
    const result = await runtime.runPythonAsync(data.code, {globals: namespace, filename: 'programme.py'});
    if (result && typeof result.destroy === 'function') result.destroy();
  } catch (error) {
    failed = true;
    const message = String(error);
    const userTrace = message.indexOf('  File "programme.py"');
    let display = userTrace >= 0 ? message.slice(userTrace) : message;
    if (message.trimEnd().endsWith('EOFError: EOF when reading a line')) {
      display += '\nAjoute une réponse par appel à input() dans « Entrées pour input() ».';
    }
    send('stderr', display + '\n');
  } finally {
    namespace.destroy();
    postMessage({type: 'done', failed});
  }
};
