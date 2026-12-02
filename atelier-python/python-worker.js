const runtimeUrl = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let runtime;
let remainingOutput;
let plotCount;
let plotsReady = false;
const plotSetup = "import base64\nimport io\nimport matplotlib\nfrom atelier_plot_bridge import display_png\n\nmatplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt\n\ndef show(*args, **kwargs):\n    for number in plt.get_fignums():\n        figure = plt.figure(number)\n        with io.BytesIO() as image:\n            figure.savefig(image, format=\"png\")\n            display_png(base64.b64encode(image.getvalue()).decode(\"ascii\"))\n        plt.close(figure)\n\nplt.show = show";
const send = (type, text) => postMessage({type, text});
function displayPlot(png) {
  if (plotCount >= 12) throw new Error('Une exécution peut afficher jusqu’à 12 figures.');
  if (png.length > 8000000) throw new Error('La figure est trop grande pour être affichée.');
  plotCount++;
  postMessage({type: 'plot', png});
}
function preparePlots() {
  if (!Object.hasOwn(runtime.loadedPackages, 'matplotlib')) return;
  if (!plotsReady) {
    runtime.registerJsModule('atelier_plot_bridge', {display_png: displayPlot});
    runtime.runPython(plotSetup);
    plotsReady = true;
  }
  runtime.runPython("import matplotlib.pyplot as _atelier_plt; _atelier_plt.close('all')");
}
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
  remainingOutput = 50000;
  plotCount = 0;
  runtime.setStdout({batched: text => stream('stdout', text)});
  runtime.setStderr({batched: text => stream('stderr', text)});
  const lines = data.inputs === '' ? [] : data.inputs.split('\n');
  runtime.setStdin({stdin: () => lines.shift() ?? null, isatty: false});
  let failed = false;
  const namespace = runtime.toPy(new Map([['__name__', '__main__']]));
  try {
    await runtime.loadPackagesFromImports(data.code, {
      messageCallback: () => postMessage({type: 'packages'}),
      errorCallback: message => stream('stderr', message)
    });
    preparePlots();
    postMessage({type: 'ready'});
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
