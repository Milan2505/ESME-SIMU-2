// États du jeu (lot 9, point 2, 03/12/2026) : où en est le joueur, au lieu de trois booléens écrits de partout dans
// simulator.js (inMenu, inHangar, choosingSpawn). Les changements d'état ont un nom ; chacun écrit exactement ce
// qu'écrivait le code qu'il remplace (même comportement) :
//   menu()          menu principal ouvert                     (openMainMenu)
//   closeMenu()     menu principal fermé, le reste inchangé   (closeMainMenu)
//   airportChoice() choix de l'aérodrome                      (openAirportChoice)
//   hangar()        avion présenté au hangar                  (openHangar)
//   leaveHangar()   sortie du hangar, le reste inchangé       (leaveHangar)
//   spawnChoice()   choix du départ (survol de l'aérodrome)   (openSpawnDialog)
//   fly()           départ choisi : en vol                    (closeSpawnDialog)
//   warmView(kind)  vues du préchauffage                      (placeWarmView : 'hangar', 'ensemble', 'piste'…)
//   save() / restore(saved) : état gardé et remis (warmUpWorld)
// Lecture : inMenu, inHangar, choosingSpawn (pas encore d'avion dans le monde : menu, carte, aérodrome, hangar, départ),
// screen (nom de l'écran : 'menu', 'hangar', 'depart' ou 'vol' ; les écrans de la carte et de l'aérodrome sont des
// fenêtres, voir gamePhase dans simulator.js). Pur.

export class GameState {
    constructor() {
        this._menu = false;
        this._hangar = false;
        this._spawn = false;
        this.changes = 0;   // (nombre de changements : tests, diagnostic)
    }

    get inMenu() { return this._menu; }
    get inHangar() { return this._hangar; }
    get choosingSpawn() { return this._spawn; }
    get screen() {
        if (this._menu) return 'menu';
        if (this._hangar) return 'hangar';
        return this._spawn ? 'depart' : 'vol';
    }

    _set(menu, hangar, spawn) {
        this._menu = menu;
        this._hangar = hangar;
        this._spawn = spawn;
        this.changes++;
    }

    menu() { this._set(true, false, true); }
    closeMenu() { this._set(false, this._hangar, this._spawn); }
    airportChoice() { this._set(this._menu, false, true); }
    hangar() { this._set(this._menu, true, true); }
    leaveHangar() { this._set(this._menu, false, this._spawn); }
    spawnChoice() { this._set(this._menu, this._hangar, true); }
    fly() { this._set(this._menu, this._hangar, false); }
    warmView(kind) { this._set(false, kind === 'hangar', kind === 'ensemble' || kind === 'hangar'); }

    // (préchauffage : état gardé puis remis tel quel)
    save() { return { menu: this._menu, hangar: this._hangar, spawn: this._spawn }; }
    restore(saved) { this._set(saved.menu, saved.hangar, saved.spawn); }
}
