/* 
 * js/worker.js
 * El metrónomo del sistema.
 * Mantiene el ritmo incluso si la pestaña está en segundo plano.
 */

let timerId = null;
let interval = 100; // Resolución de 100ms (suficiente para UI fluida)

self.onmessage = function (e) {
    const command = e.data;

    if (command === 'START') {
        if (!timerId) {
            timerId = setInterval(() => {
                // Enviamos un mensaje vacío solo para despertar al hilo principal
                // y decirle que recalcule el tiempo.
                self.postMessage('TICK');
            }, interval);
        }
    } else if (command === 'STOP') {
        if (timerId) {
            clearInterval(timerId);
            timerId = null;
        }
    }
};