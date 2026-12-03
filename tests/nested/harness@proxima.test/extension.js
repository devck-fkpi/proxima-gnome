// Solo para la shell aislada de tests/nested/run-nested.sh. Nunca se instala en la sesión real.
// Activa el modo inseguro para poder usar org.gnome.Shell.Eval y Screenshot desde fuera.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class Harness extends Extension {
    enable() {
        global.context.unsafe_mode = true;
    }

    disable() {
        global.context.unsafe_mode = false;
    }
}
