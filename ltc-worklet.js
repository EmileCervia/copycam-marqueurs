// Fil audio : regroupe les échantillons du micro par blocs de 2048 et les envoie à la page avec
// la position de fin du bloc (échantillons depuis le début), qui sert à les dater.
class CapteurLtc extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bloc = new Float32Array(2048);
    this.n = 0;
    this.total = 0;
  }

  process(entrees) {
    const canal = entrees[0] && entrees[0][0];
    if (canal) {
      for (let k = 0; k < canal.length; k++) {
        this.bloc[this.n++] = canal[k];
        this.total += 1;
        if (this.n === this.bloc.length) {
          this.port.postMessage({ echantillons: this.bloc, fin: this.total });
          this.bloc = new Float32Array(2048);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("capteur-ltc", CapteurLtc);
