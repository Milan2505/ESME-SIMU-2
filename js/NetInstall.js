// Téléchargements du jeu par Net.js (file d'attente, essais, reprise, empreintes, journal) : importé par simulator.js
// juste après MemoryWatch.js, avant tout module qui télécharge quelque chose
import { ImageLoader } from 'three';
import { installNet } from './Net.js';

installNet({ ImageLoader });
