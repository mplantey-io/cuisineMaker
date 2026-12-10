import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

// ---------------------------------------------------------------------------
// Catalogue unifié — tout objet est placé librement (x, y, angle) dans une
// pièce, quel que soit son type. "band" ne sert plus qu'au rendu (opacité,
// hauteur de pose) — il n'y a plus de notion de mur porteur.
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Volumes réalistes — un meuble peut être décrit par plusieurs boîtes ("parts"),
// en cm dans le repère de l'objet : x = largeur (centre), z = profondeur (centre,
// +z = façade), y = hauteur depuis la base de l'objet (bas de la boîte).
// Sans "parts", l'objet reste une simple boîte (comportement historique).
// ---------------------------------------------------------------------------
const MB = { plinth: 5, setback: 8, facadeT: 1.8, gap: 0.4 };
const MB_BODY = "#ece7dd", MB_PLINTH = "#3a3d42", MB_HANDLE = "#b9bcc0", MB_APPLI = "#25282d";
// Cylindre (ou cylindre elliptique : w et d sont les deux diamètres), base à y, centré en x/z.
function mbCyl(x, y, z, w, h, d, color, alpha) { return { ...mbBox(x, y, z, w, h, d, color, alpha), cyl: true }; }
function mbBox(x, y, z, w, h, d, color, alpha) { return alpha == null ? { x, y, z, w, h, d, color } : { x, y, z, w, h, d, color, alpha }; }
// Ouvertures (repère de l'objet : x = largeur, z = épaisseur du mur, y depuis le bas de l'ouverture).
// Cadre + vantail(s) ou vitrage ; les vitrages sont transparents (alpha).
const OP_FRAME = "#f1ece3", OP_LEAF = "#d8c3a3", OP_METAL = "#b8bcc2", OP_GLASS = "#bfe3f2";
function doorParts(w, d, h) {
  const t = Math.min(4, w / 10);
  return [
    mbBox(-(w - t) / 2, 0, 0, t, h, d, OP_FRAME), mbBox((w - t) / 2, 0, 0, t, h, d, OP_FRAME),
    mbBox(0, h - t, 0, Math.max(1, w - 2 * t), t, d, OP_FRAME),
    mbBox(0, 0, 0, Math.max(1, w - 2 * t), h - t, 3.5, OP_LEAF),
    mbBox(w / 2 - t - 8, 98, 2.6, 12, 2, 2.4, OP_METAL),
  ];
}
// Huisserie seule (passage sans vantail) : deux montants + traverse.
function doorFrameParts(w, d, h) {
  const t = Math.min(4, w / 10);
  return [
    mbBox(-(w - t) / 2, 0, 0, t, h, d, OP_FRAME), mbBox((w - t) / 2, 0, 0, t, h, d, OP_FRAME),
    mbBox(0, h - t, 0, Math.max(1, w - 2 * t), t, d, OP_FRAME),
  ];
}
function doubleDoorParts(w, d, h) {
  const t = Math.min(4, w / 10), lw = Math.max(1, (w - 2 * t - 0.4) / 2);
  return [
    mbBox(-(w - t) / 2, 0, 0, t, h, d, OP_FRAME), mbBox((w - t) / 2, 0, 0, t, h, d, OP_FRAME),
    mbBox(0, h - t, 0, Math.max(1, w - 2 * t), t, d, OP_FRAME),
    mbBox(-(lw + 0.4) / 2, 0, 0, lw, h - t, 3.5, OP_LEAF), mbBox((lw + 0.4) / 2, 0, 0, lw, h - t, 3.5, OP_LEAF),
    mbBox(-6, 98, 2.6, 2, 12, 2.4, OP_METAL), mbBox(6, 98, 2.6, 2, 12, 2.4, OP_METAL),
  ];
}
function windowParts(w, d, h) {
  const t = Math.min(4, w / 8, h / 8), parts = [
    mbBox(-(w - t) / 2, 0, 0, t, h, d, OP_FRAME), mbBox((w - t) / 2, 0, 0, t, h, d, OP_FRAME),
    mbBox(0, 0, 0, Math.max(1, w - 2 * t), t, d, OP_FRAME), mbBox(0, h - t, 0, Math.max(1, w - 2 * t), t, d, OP_FRAME),
    mbBox(0, t, 0, Math.max(1, w - 2 * t), Math.max(1, h - 2 * t), 0.8, OP_GLASS, 0.35),
  ];
  if (w >= 120) parts.push(mbBox(0, t, 0, 3, Math.max(1, h - 2 * t), 3, OP_FRAME));
  return parts;
}
function bayParts(w, d, h) {
  const n = Math.max(2, Math.round(w / 90)), rail = 6, post = 5, parts = [
    mbBox(0, 0, 0, w, rail, d, OP_FRAME), mbBox(0, h - rail, 0, w, rail, d, OP_FRAME),
  ];
  for (let k = 0; k <= n; k++) {
    const x = Math.min(w / 2 - post / 2, Math.max(-w / 2 + post / 2, -w / 2 + (k * w) / n));
    parts.push(mbBox(x, rail, 0, post, h - 2 * rail, d, OP_FRAME));
  }
  for (let i = 0; i < n; i++) parts.push(mbBox(-w / 2 + ((i + 0.5) * w) / n, rail, 0, Math.max(1, w / n - post), h - 2 * rail, 0.8, OP_GLASS, 0.35));
  return parts;
}
function glassScreenParts(w, d, h) {
  return [
    mbBox(0, 1, 0, Math.max(1, w - 1), h - 2, 0.8, OP_GLASS, 0.35),
    mbBox(0, 0, 0, w, 2, 2, OP_METAL), mbBox(0, h - 2, 0, w, 2, 2, OP_METAL),
  ];
}
// Paroi vitrée toute hauteur : vitrage, rails haut et bas, montants aux extrémités et meneaux tous les ~110 cm.
function glassPartitionParts(w, d, h) {
  const parts = [mbBox(0, 2, 0, Math.max(1, w - 4), h - 4, 0.8, OP_GLASS, 0.3), mbBox(0, 0, 0, w, 2, Math.max(d, 3), OP_METAL), mbBox(0, h - 2, 0, w, 2, Math.max(d, 3), OP_METAL)];
  const n = Math.max(1, Math.round(w / 110));
  for (let i = 0; i <= n; i++) parts.push(mbBox(-w / 2 + 1 + (i * (w - 2)) / n, 2, 0, 2, h - 4, Math.max(d, 3), OP_METAL));
  return parts;
}
// Porte-manteau mural : planche et patères. Porte-manteau sur pied : base, mât et deux étages de crochets.
function coatRackWallParts(w, d) {
  const parts = [mbBox(0, 0, -d / 2 + 1, w, 10, 2, "#b98a52")];
  const n = Math.max(2, Math.floor(w / 20));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / n;
    parts.push(mbBox(x, 4.5, -d / 2 + 2 + (d - 2) / 2, 1.2, 1.2, d - 2, OP_METAL), mbBox(x, 4.5, d / 2 - 0.6, 1.4, 4, 1.2, OP_METAL));
  }
  return parts;
}
function coatRackStandParts(w, d) {
  const s = Math.min(w, d), arm = Math.max(4, s / 2 - 3), parts = [mbBox(0, 0, 0, s, 2, s, "#3a3d42"), mbBox(0, 2, 0, 3.5, 168, 3.5, "#6a5a45")];
  [165, 150].forEach((y) => parts.push(
    mbBox(arm / 2, y, 0, arm, 1.5, 1.5, OP_METAL), mbBox(-arm / 2, y, 0, arm, 1.5, 1.5, OP_METAL),
    mbBox(0, y, arm / 2, 1.5, 1.5, arm, OP_METAL), mbBox(0, y, -arm / 2, 1.5, 1.5, arm, OP_METAL)));
  return parts;
}
function shadeHex(hex, f) {
  const n = parseInt(hex.replace("#", ""), 16), c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("");
}
// Canapé / fauteuil : pieds, châssis, assises, dossier à coussins, accoudoirs. Le dossier est côté -z.
function sofaParts(w, d, color) {
  const arm = Math.min(14, w / 6), back = Math.min(20, d / 3), footH = 8, baseH = 22, seatTop = 46, H = 85;
  const soft = shadeHex(color, 1.12), dark = shadeHex(color, 0.78), parts = [];
  const fx = w / 2 - 5, fz = d / 2 - 5;
  [[-fx, -fz], [fx, -fz], [-fx, fz], [fx, fz]].forEach(([x, z]) => parts.push(mbBox(x, 0, z, 5, footH, 5, "#3a3d42")));
  parts.push(mbBox(0, footH, 0, w, baseH, d, dark));
  parts.push(mbBox(0, footH + baseH, -d / 2 + back / 2, w, H - footH - baseH, back, color)); // dossier (cadre)
  [-1, 1].forEach((sx) => parts.push(mbBox(sx * (w / 2 - arm / 2), footH + baseH, 0, arm, 62 - footH - baseH, d, color)));
  const inner = w - 2 * arm, n = Math.max(1, Math.round(inner / 65)), cw = inner / n, seatD = d - back;
  for (let i = 0; i < n; i++) {
    const x = -inner / 2 + cw * (i + 0.5);
    parts.push(mbBox(x, footH + baseH, back / 2, cw - 0.8, seatTop - footH - baseH, seatD - 0.5, soft));
    parts.push(mbBox(x, seatTop, -d / 2 + back + 7, cw - 0.8, 78 - seatTop, 14, soft));
  }
  return parts;
}
// Table basse : plateau, tablette basse et quatre pieds.
function coffeeTableParts(w, d, color) {
  const top = 40, t = 3, leg = 4, inset = Math.min(5, w / 8, d / 8), dark = shadeHex(color, 0.7), parts = [];
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => parts.push(mbBox(sx * (w / 2 - inset), 0, sz * (d / 2 - inset), leg, top - t, leg, dark)));
  parts.push(mbBox(0, top - t, 0, w, t, d, color));
  parts.push(mbBox(0, 12, 0, w - 2 * inset - leg, 2, d - 2 * inset - leg, dark));
  return parts;
}
// Radiateur à panneaux : plaques avant et arrière, grille supérieure, robinets. Sèche-serviettes : montants et barreaux.
function radiatorParts(w, d, h) {
  const parts = [mbBox(0, 0, -d / 2 + 1.5, w, h, 3, "#f4f4f2"), mbBox(0, 0, d / 2 - 1.2, w, h, 2.4, "#f8f8f6"), mbBox(0, h - 2, 0, w - 2, 2.5, d - 1, "#e4e4e0")];
  const n = Math.max(2, Math.floor(w / 6));
  for (let i = 1; i < n; i++) parts.push(mbBox(-w / 2 + (w * i) / n, 2, d / 2 - 0.2, 0.8, h - 6, 0.4, "#dcdcd8"));
  parts.push(mbBox(-w / 2 + 3, -3, 0, 2.5, 3, 2.5, OP_METAL), mbBox(w / 2 - 3, -3, 0, 2.5, 3, 2.5, OP_METAL));
  return parts;
}
function towelRadiatorParts(w, d, h) {
  const parts = [mbBox(-w / 2 + 1.5, 0, 0, 3, h, d, "#f4f4f2"), mbBox(w / 2 - 1.5, 0, 0, 3, h, d, "#f4f4f2")];
  const n = Math.max(4, Math.floor(h / 8));
  for (let i = 0; i < n; i++) parts.push(mbBox(0, 3 + ((h - 8) * i) / (n - 1), 0, w - 6, 2.4, 2.4, "#f4f4f2"));
  return parts;
}

// --- Mobilier détaillé (volumes simples mais reconnaissables). Repère objet : dossier / arrière côté -z. ---
function bedParts(w, d, color) {
  const mattress = "#f1ede6", duvet = shadeHex(color, 1.25), parts = [];
  const hb = 5; // tête de lit
  parts.push(mbBox(0, 0, -d / 2 + hb / 2, w, 100, hb, color));
  parts.push(mbBox(0, 8, hb / 2, w, 18, d - hb, color)); // sommier / cadre
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => parts.push(mbBox(sx * (w / 2 - 3), 0, sz * (d / 2 - 3), 5, 8, 5, "#3a3d42"))));
  parts.push(mbBox(0, 26, hb / 2, w - 4, 20, d - hb - 2, mattress));
  const pw = Math.min(70, w / 2 - 6), n = w >= 130 ? 2 : 1;
  for (let i = 0; i < n; i++) parts.push(mbBox(n === 1 ? 0 : (i ? 1 : -1) * w / 4, 46, -d / 2 + hb + 20, pw, 11, 35, "#ffffff"));
  parts.push(mbBox(0, 30, hb / 2 + 30, w + 2, 20, d - hb - 60 - 4, duvet)); // couette (retombe sur les côtés)
  return parts;
}
function roundTableParts(w, d, color, top = 75) {
  const dark = shadeHex(color, 0.7);
  return [mbCyl(0, 0, 0, w * 0.45, 3, d * 0.45, dark), mbCyl(0, 3, 0, Math.max(6, w * 0.12), top - 6, Math.max(6, d * 0.12), dark), mbCyl(0, top - 3, 0, w, 3, d, color)];
}
function tableParts(w, d, color) {
  const top = 75, t = 3, leg = 6, inset = Math.min(6, w / 8, d / 8), dark = shadeHex(color, 0.75), parts = [];
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => parts.push(mbBox(sx * (w / 2 - inset), 0, sz * (d / 2 - inset), leg, top - t - 4, leg, dark)));
  parts.push(mbBox(0, top - t - 4, 0, w - 2 * inset, 4, d - 2 * inset, dark)); // ceinture
  parts.push(mbBox(0, top - t, 0, w, t, d, color));
  return parts;
}
function deskParts(w, d, color) {
  const top = 75, t = 3, dark = shadeHex(color, 0.78), parts = [];
  [-1, 1].forEach((sx) => parts.push(mbBox(sx * (w / 2 - 1.5), 0, 0, 3, top - t, d - 4, dark)));
  parts.push(mbBox(0, 20, -d / 2 + 4, w - 6, top - t - 20, 1.5, dark)); // fond
  parts.push(mbBox(0, top - t, 0, w, t, d, color));
  return parts;
}
function toiletParts(w, d) {
  const white = "#eef3f6", parts = [];
  parts.push(mbBox(0, 0, d / 2 - d * 0.32, w * 0.5, 38, d * 0.5, white)); // pied de cuvette
  parts.push(mbBox(0, 38, d / 2 - d * 0.36, w * 0.95, 4, d * 0.72, "#ffffff")); // lunette
  parts.push(mbBox(0, 18, d / 2 - d * 0.32, w * 0.8, 20, d * 0.55, white));
  parts.push(mbBox(0, 38, -d / 2 + 7, w, 42, 14, white)); // réservoir
  parts.push(mbBox(0, 80, -d / 2 + 7, 6, 1.5, 4, OP_METAL)); // bouton
  return parts;
}
function vanityParts(w, d) {
  const parts = mbUnit({ w, d, plinth: 0, bodyH: 80, color: "#dfe8ee", cols: w >= 70 ? 2 : 1 });
  parts.push(mbBox(0, 80, 0, w, 5, d, "#f4f7f9"), mbBox(0, 85, 0, w * 0.55, 0.4, d * 0.6, "#c3ced6"), mbBox(0, 85, -d / 2 + 4, 3, 14, 3, OP_METAL));
  return parts;
}
function bathtubParts(w, d) {
  const white = "#f4f7f9", t = 5, h = 55, parts = [mbBox(0, 0, 0, w, 14, d, white)];
  parts.push(mbBox(-w / 2 + t / 2, 14, 0, t, h - 14, d, white), mbBox(w / 2 - t / 2, 14, 0, t, h - 14, d, white));
  parts.push(mbBox(0, 14, -d / 2 + t / 2, w - 2 * t, h - 14, t, white), mbBox(0, 14, d / 2 - t / 2, w - 2 * t, h - 14, t, white));
  parts.push(mbBox(0, 40, 0, w - 2 * t - 2, 0.5, d - 2 * t - 2, "#bfe3f2", 0.5));
  parts.push(mbBox(w / 2 - 14, h, 0, 4, 2, 4, OP_METAL));
  return parts;
}
function tvParts(w, d, h) {
  return [mbBox(0, 0, 0, w, h, d, "#15171b"), mbBox(0, 1.5, d / 2 + 0.05, w - 3, h - 3, 0.2, "#0a0b0e"), mbBox(0, 0, -d / 2 - 0.5, w * 0.25, h * 0.4, 1, "#3a3d42")];
}
function wardrobeParts(w, d) {
  return mbUnit({ w, d, plinth: 4, bodyH: 196, color: "#5a6b7a", cols: Math.max(2, Math.round(w / 50)), handle: "v" });
}
function rugParts(w, d, color) {
  const b = Math.min(6, w / 10, d / 10);
  return [mbBox(0, 0, 0, w, 1.2, d, shadeHex(color, 0.85)), mbBox(0, 1.2, 0, w - 2 * b, 0.3, d - 2 * b, color)];
}
function floorLampParts(w, d) {
  const s = Math.min(w, d);
  return [mbBox(0, 0, 0, s * 0.6, 2, s * 0.6, "#3a3d42"), mbBox(0, 2, 0, 2, 150, 2, OP_METAL), mbBox(0, 130, 0, s, 28, s, "#f2e8cf", 0.9)];
}
function plantParts(w, d) {
  const s = Math.min(w, d), leaf = "#4f7d45", parts = [mbBox(0, 0, 0, s * 0.55, 28, s * 0.55, "#8b5e3c"), mbBox(0, 28, 0, 3, 30, 3, "#5a4630")];
  [[0, 55, 0, s * 0.9, 40], [s * 0.15, 85, -s * 0.1, s * 0.7, 30], [-s * 0.15, 105, s * 0.1, s * 0.5, 22]].forEach(([x, y, z, ss, hh]) => parts.push(mbBox(x, y, z, ss, hh, ss, leaf)));
  return parts;
}
function mirrorParts(w, d, h) {
  return [mbBox(0, 0, 0, w, h, d, "#3a3d42"), mbBox(0, 1.5, d / 2 + 0.05, w - 3, h - 3, 0.3, "#cfe0ea", 0.8)];
}
function pendantParts(w, d, h) {
  const s = Math.min(w, d);
  return [mbBox(0, 20, 0, s, h - 20, s, "#f2e8cf", 0.9), mbBox(0, 0, 0, 0.6, 20, 0.6, "#3a3d42"), mbBox(0, 19, 0, s * 0.3, 2, s * 0.3, OP_METAL)];
}
function washerParts(w, d) {
  return [mbBox(0, 0, 0, w, 85, d, "#f4f4f2"), mbBox(0, 18, d / 2 + 0.2, Math.min(w - 12, 44), Math.min(w - 12, 44), 0.6, "#2a2f36"), mbBox(0, 18 + 6, d / 2 + 0.6, Math.min(w - 20, 32), Math.min(w - 20, 32), 0.4, "#9fb7c6", 0.7), mbBox(0, 76, d / 2 + 0.2, w - 10, 6, 0.6, "#d0d3d8")];
}

// --- Robinetterie et réseaux (dimensions courantes, détails simplifiés). Avant de l'objet = +z, mur = -z. ---
const CHROME = "#c9cdd2", PLATE = "#f4f4f2";
// Mitigeur à bec (évier / lavabo) : embase, corps, bec en col de cygne et manette.
function faucetParts(w, d, h) {
  const bz = -d / 2 + 3, nz = d / 2 - 3, parts = [mbCyl(0, 0, bz, 4.5, 2, 4.5, CHROME), mbBox(0, 2, bz, 2.6, h - 6, 2.6, CHROME)];
  parts.push(mbBox(0, h - 4.5, (bz + nz) / 2, 2.4, 2.4, nz - bz + 2.6, CHROME), mbBox(0, h - 9.5, nz, 2.4, 5, 2.4, CHROME));
  parts.push(mbBox(Math.min(3.5, w / 2), Math.max(6, h * 0.45), bz, Math.min(6, w), 1.6, 1.6, CHROME));
  return parts;
}
// Robinet de bord de baignoire : embase, bec central et deux manettes.
function bathFaucetParts(w, d, h) {
  const parts = [mbBox(0, 0, 0, w, 1.5, d, CHROME), mbBox(0, 1.5, -d / 2 + 3, 3, h - 5, 3, CHROME), mbBox(0, h - 5, 0, 3, 2.5, d - 3, CHROME), mbBox(0, h - 7.5, d / 2 - 3, 3, 3, 3, CHROME)];
  [-1, 1].forEach((sx) => parts.push(mbBox(sx * (w / 2 - 3), 1.5, -d / 2 + 3, 2.5, h * 0.35, 2.5, CHROME), mbBox(sx * (w / 2 - 3), 1.5 + h * 0.35, -d / 2 + 3, 5, 1.5, 2.5, CHROME)));
  return parts;
}
// Colonne de douche : rail, mitigeur, bras et pommeau fixe, support de douchette.
function showerColumnParts(w, d, h) {
  const bz = -d / 2 + 2, parts = [mbBox(0, 0, bz, 3, h, 3, CHROME), mbBox(0, h * 0.45, -d / 2 + 4.5, Math.min(8, w), 10, 5, CHROME), mbBox(Math.min(5.5, w / 2), h * 0.5, -d / 2 + 4.5, 5, 1.6, 1.6, CHROME)];
  const L = d - 10;
  parts.push(mbBox(0, h - 3, -d / 2 + 3 + L / 2, 2, 2, L, CHROME), mbCyl(0, h - 5, d / 2 - 8, Math.min(w, 22), 2, Math.min(w, 22), CHROME));
  parts.push(mbBox(0, h * 0.7, -d / 2 + 5, 5, 9, 5, CHROME), mbCyl(0, h * 0.7 + 9, -d / 2 + 5, 3.2, 14, 3.2, "#9aa0a6"), mbCyl(0, h * 0.7 + 23, -d / 2 + 5, 7, 3, 7, CHROME));
  return parts;
}
// Mitigeur de douche mural : platine, corps, manettes, sortie basse.
function wallMixerParts(w, d, h) {
  const parts = [mbBox(0, h * 0.35, -d / 2 + 1, w, h * 0.65, 2, CHROME), mbBox(0, h * 0.4, -d / 2 + 4, w * 0.6, h * 0.5, 4, CHROME)];
  [-1, 1].forEach((sx) => parts.push(mbBox(sx * w * 0.32, h * 0.6, -d / 2 + 7, 2, 2, 3, CHROME)));
  parts.push(mbBox(0, 0, -d / 2 + 4, 2.2, h * 0.4, 2.2, CHROME));
  return parts;
}
// Pommeau de pluie : bras mural + disque.
function rainHeadParts(w, d, h) {
  const R = Math.min(w, d), L = d - R / 2;
  return [mbBox(0, h - 2.5, -d / 2 + L / 2, 2.5, 2.5, L, CHROME), mbCyl(0, h - 5.5, d / 2 - R / 2, R, 2, R, CHROME), mbCyl(0, h - 6.5, d / 2 - R / 2, R - 4, 1, R - 4, "#9aa0a6")];
}
// Douchette sur support mural.
function handShowerParts(w, d, h) {
  return [mbBox(0, 0, -d / 2 + 1, w, 4, 2, CHROME), mbBox(0, 0, -d / 2 + 3.5, 3, 4, 3, CHROME), mbCyl(0, 4, -d / 2 + 4, 3.2, h - 10, 3.2, "#9aa0a6"), mbCyl(0, h - 6, -d / 2 + 4, Math.min(w, d) - 1, 3, Math.min(w, d) - 1, CHROME)];
}
// Prises, interrupteur : platine + organes en façade.
function outletParts(w, h, d, kind) {
  const parts = [mbBox(0, 0, -d / 2 + 0.5, w, h, 1, PLATE)];
  const n = kind === "double" ? 2 : 1, cw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + cw * (i + 0.5);
    if (kind === "switch") parts.push(mbBox(x, h * 0.15, d / 2 - 0.2, w * 0.45, h * 0.7, 0.6, "#e8e8e4"));
    else if (kind === "rj45") parts.push(mbBox(x, h * 0.3, d / 2 - 0.2, w * 0.35, h * 0.4, 0.6, "#2a2f36"));
    else if (kind === "p32") parts.push(mbBox(x, h * 0.15, d / 2 - 0.2, w * 0.7, h * 0.7, 1, "#c93a2b"));
    else { parts.push(mbBox(x, h * 0.2, d / 2 - 0.2, cw * 0.6, h * 0.6, 0.6, "#e8e8e4")); [-1, 1].forEach((sx) => parts.push(mbBox(x + sx * cw * 0.14, h * 0.45, d / 2 + 0.2, 0.8, 1, 0.3, "#3a3d42"))); }
  }
  return parts;
}
function panelParts(w, h, d) {
  const parts = [mbBox(0, 0, 0, w, h, d, "#e9e9e5"), mbBox(0, 2, d / 2 + 0.1, w - 4, h - 4, 0.3, "#d8d8d3")];
  for (let i = 0; i < 3; i++) parts.push(mbBox(0, 6 + i * ((h - 14) / 2), d / 2 + 0.4, w - 8, 3, 0.6, "#8b9097"));
  return parts;
}
function gasParts(d) {
  return [mbBox(0, 0, -d / 2 + 0.5, 8, 8, 1, "#e0b400"), mbBox(0, 2.5, -d / 2 + 4, 3, 3, d - 2, "#e0b400"), mbBox(0, 1.8, d / 2 - 0.5, 4.5, 4.5, 1, "#c99a00")];
}
function floorDrainParts(w, d) {
  return [mbCyl(0, 0, 0, w, 1.2, d, CHROME), mbCyl(0, 1.2, 0, w * 0.7, 0.2, d * 0.7, "#3a3d42")];
}
function wallDrainParts(w, d) {
  return [mbBox(0, 0, -d / 2 + 0.5, w + 3, w + 3, 1, PLATE), mbBox(0, 1.5, -d / 2 + d / 2, w, w, d - 1, "#8b9097")];
}
// Chaise : assise, quatre pieds, dossier (deux montants + panneau). Le dossier est côté -z (le devant de la chaise regarde +z).
function chairParts(w, d, color) {
  const leg = Math.min(3.5, w / 6), seatH = 45, seatT = 3, backH = 45, legColor = "#4d5b49";
  const lx = w / 2 - leg / 2, lz = d / 2 - leg / 2;
  const parts = [];
  [[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].forEach(([x, z]) => parts.push(mbBox(x, 0, z, leg, seatH - seatT, leg, legColor)));
  parts.push(mbBox(0, seatH - seatT, 0, w, seatT, d, color));
  [-lx, lx].forEach((x) => parts.push(mbBox(x, seatH, -lz, leg, backH, leg, legColor)));
  parts.push(mbBox(0, seatH + backH * 0.3, -d / 2 + 1.25, Math.max(1, w - 2 * leg), backH * 0.6, 2.5, color));
  return parts;
}

// Façades d'une travée. rows = poids de hauteur de chaque façade, du bas vers le haut
// (négatif = appareil encastré : sombre, sans poignée) ; cols = nombre de vantaux.
// handle : "h" (barre horizontale, tiroirs) ou "v" (barre verticale, portes) ; low = poignée côté bas.
function mbFronts({ x0, w, zFront, y0, h, color, rows, cols = 1, handle, low = false }) {
  const t = MB.facadeT, g = MB.gap, out = [];
  const kind = handle || (rows.length > 1 ? "h" : "v");
  const fw = (w - g * (cols + 1)) / cols;
  const total = rows.reduce((s, r) => s + Math.abs(r), 0);
  const avail = h - g * (rows.length + 1);
  let y = y0 + g;
  rows.forEach((r) => {
    const fh = (avail * Math.abs(r)) / total;
    for (let c = 0; c < cols; c++) {
      const fx = x0 - w / 2 + g + fw / 2 + c * (fw + g);
      out.push(mbBox(fx, y, zFront - t / 2, fw, fh, t, r < 0 ? MB_APPLI : color));
      if (r > 0) {
        if (kind === "h") out.push(mbBox(fx, low ? y + 3 : y + fh - 4, zFront + 0.75, Math.min(fw * 0.7, 40), 1.2, 1.5, MB_HANDLE));
        else {
          const hh = Math.min(fh * 0.4, 30);
          const hx = cols > 1 ? fx + (c < cols / 2 ? 1 : -1) * (fw / 2 - 3) : fx + fw / 2 - 3;
          out.push(mbBox(hx, low ? y + 3 : y + fh - hh - 4, zFront + 0.75, 1.2, hh, 1.5, MB_HANDLE));
        }
      }
    }
    y += fh + g;
  });
  return out;
}
// Caisson rectangulaire : socle en retrait (si plinth > 0) + caisson + façades.
function mbUnit({ w, d, plinth = MB.plinth, bodyH, color, rows = [1], cols = 1, handle, low }) {
  const t = MB.facadeT, parts = [];
  if (plinth > 0) parts.push(mbBox(0, 0, -MB.setback / 2, w - 0.4, plinth, d - MB.setback, MB_PLINTH));
  parts.push(mbBox(0, plinth, -t / 2, w, bodyH, d - t, MB_BODY));
  return parts.concat(mbFronts({ x0: 0, w, zFront: d / 2, y0: plinth, h: bodyH, color, rows, cols, handle, low }));
}
// Caisson d'angle en L : une branche le long du mur du fond (profondeur "leg"), une le long du mur
// de gauche (largeur "leg"). Le carré w-leg × d-leg à l'avant-droite reste vide.
function mbCornerL({ w, d, leg, plinth = MB.plinth, bodyH, color, handle, low }) {
  const t = MB.facadeT, parts = [];
  const zA = -d / 2 + leg, xB = -w / 2 + leg;
  const xA = (xB + w / 2) / 2, wA = w - leg;
  if (plinth > 0) {
    parts.push(mbBox(xA, 0, -d / 2 + (leg - MB.setback) / 2, wA - 0.2, plinth, leg - MB.setback, MB_PLINTH));
    parts.push(mbBox(-w / 2 + leg / 2, 0, -MB.setback / 2, leg, plinth, d - MB.setback, MB_PLINTH));
  }
  parts.push(mbBox(xA, plinth, -d / 2 + leg / 2, wA, bodyH, leg, MB_BODY));
  parts.push(mbBox(-w / 2 + leg / 2, plinth, -t / 2, leg, bodyH, d - t, MB_BODY));
  return parts
    .concat(mbFronts({ x0: xA, w: wA, zFront: zA + t, y0: plinth, h: bodyH, color, rows: [1], handle, low }))
    .concat(mbFronts({ x0: -w / 2 + leg / 2, w: leg, zFront: d / 2, y0: plinth, h: bodyH, color, rows: [1], handle, low }));
}
// Étagère ouverte : fond, deux montants et trois tablettes.
function mbOpenShelf({ w, d, h, color }) {
  const parts = [mbBox(0, 0, -d / 2 + 0.8, w, h, 1.6, MB_BODY), mbBox(-w / 2 + 0.9, 0, 0, 1.8, h, d, MB_BODY), mbBox(w / 2 - 0.9, 0, 0, 1.8, h, d, MB_BODY)];
  [0, (h - 1.8) / 2, h - 1.8].forEach((y) => parts.push(mbBox(0, y, 0, w - 3.6, 1.8, d, color)));
  return parts;
}

const MB_BAS_BODY = 82.8, MB_COL_BODY = 207;
const MB_BAS_H = MB.plinth + MB_BAS_BODY, MB_COL_H = MB.plinth + MB_COL_BODY;
const G_BAS = "Mobalpa — Bas", G_HAUT = "Mobalpa — Hauts", G_COL = "Mobalpa — Colonnes", G_FIN = "Mobalpa — Plans & finitions";
const C_BAS = "#c9c3b6", C_HAUT = "#d6d1c6", C_COL = "#b5ad9f";
const N_SRC = "Cote publiée dans le catalogue Mobalpa 2024 (détail des prix, p. 192).";
const N_EST = "Largeurs estimées sur la grille standard : Mobalpa ne publie pas la grille complète des modules.";

function mbEntry(o) {
  return {
    id: o.id, name: o.name, group: o.group, band: o.band, symbol: null, color: o.color, height: o.height, yOffset: o.yOffset || 0,
    depthMin: o.dMin ?? o.d, depthMax: o.dMax ?? o.d, depthStep: o.dStep || 0, defaultDepth: o.d,
    widthMin: o.wMin, widthMax: o.wMax, widthStep: o.wStep || 0, defaultWidth: o.wDef,
    roundable: o.roundable, parts: o.parts, note: o.note,
  };
}
const MOBALPA_CATALOG = [
  // --- Bas : caisson 82,8 + socle 5, profondeur 60 (plan de travail en sus, voir "Plans & finitions") ---
  mbEntry({ id: "mb-bas-1p", name: "Bas 1 porte", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 30, wMax: 60, wStep: 10, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS }), note: `60 × 60 × 82,8 cm (1 porte, 2 étagères). ${N_SRC} Autres largeurs : ${N_EST}` }),
  mbEntry({ id: "mb-bas-2p", name: "Bas 2 portes", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 80, wMax: 120, wStep: 10, wDef: 90,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS, cols: 2 }), note: N_EST }),
  mbEntry({ id: "mb-bas-3t", name: "Bas 2 tiroirs + casserolier", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 60, wMax: 120, wStep: 30, wDef: 90,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS, rows: [1, 1, 2] }), note: `90 et 120 × 60 × 82,8 cm (2 tiroirs + 1 coulissant). ${N_SRC}` }),
  mbEntry({ id: "mb-bas-casserolier", name: "Casserolier 3 tiroirs", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 40, wMax: 80, wStep: 10, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS, rows: [1, 1, 1] }), note: N_EST }),
  mbEntry({ id: "mb-bas-evier", name: "Bas sous évier", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 60, wMax: 120, wStep: 10, wDef: 80,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS, cols: w >= 80 ? 2 : 1 }), note: `60 × 60 × 82,8 cm avec poubelle coulissante, fond réduit. ${N_SRC} Autres largeurs : ${N_EST}` }),
  mbEntry({ id: "mb-bas-poubelle", name: "Bas poubelles coulissant", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 30, wMax: 60, wStep: 10, wDef: 40,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS, rows: [1, 2] }), note: N_EST }),
  mbEntry({ id: "mb-bas-epices", name: "Coulissant à épices", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 15, wMax: 30, wStep: 5, wDef: 20,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS }), note: N_EST }),
  mbEntry({ id: "mb-bas-lv", name: "Bas lave-vaisselle intégrable", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 60, wMax: 60, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS }), note: `Porte d'appareil intégré 60 × 79,7 cm. ${N_SRC}` }),
  mbEntry({ id: "mb-bas-four", name: "Bas four encastrable + tiroir", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 60, wMin: 60, wMax: 60, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_BAS_BODY, color: C_BAS, rows: [1, -2] }), note: "Proportions estimées (tiroir bas, niche four au-dessus)." }),
  mbEntry({ id: "mb-bas-angle", name: "Bas d'angle en L", group: G_BAS, band: "floor", color: C_BAS, height: MB_BAS_H, d: 90, wMin: 90, wMax: 90, wDef: 90,
    parts: (w, d) => mbCornerL({ w, d, leg: 60, bodyH: MB_BAS_BODY, color: C_BAS }), note: "Hauteur 82,8 cm publiée ; emprise 90 × 90 (branches de 60) estimée. Le plan 2D affiche le carré d'emprise." }),
  // --- Hauts : alignés en haut à 220 cm, profondeur 36 ---
  mbEntry({ id: "mb-haut-abattant", name: "Haut abattant", group: G_HAUT, band: "wall", color: C_HAUT, height: 41.4, yOffset: 220 - 41.4, d: 36, wMin: 60, wMax: 120, wStep: 10, wDef: 120,
    parts: (w, d) => mbUnit({ w, d, plinth: 0, bodyH: 41.4, color: C_HAUT, handle: "h", low: true }), note: `120 × 36 × 41,4 cm, porte relevable, fond en retrait. ${N_SRC} Autres largeurs : ${N_EST}` }),
  mbEntry({ id: "mb-haut-2p", name: "Haut 2 portes", group: G_HAUT, band: "wall", color: C_HAUT, height: 70, yOffset: 150, d: 36, wMin: 60, wMax: 120, wStep: 10, wDef: 80,
    parts: (w, d) => mbUnit({ w, d, plinth: 0, bodyH: 70, color: C_HAUT, cols: w >= 70 ? 2 : 1, low: true }), note: `Hauteur 70 cm estimée (sommet à 220 cm, hauteur max. de tablette citée par Mobalpa). ${N_EST}` }),
  mbEntry({ id: "mb-haut-1p", name: "Haut 1 porte", group: G_HAUT, band: "wall", color: C_HAUT, height: 70, yOffset: 150, d: 36, wMin: 30, wMax: 60, wStep: 10, wDef: 40,
    parts: (w, d) => mbUnit({ w, d, plinth: 0, bodyH: 70, color: C_HAUT, low: true }), note: `Hauteur 70 cm estimée. ${N_EST}` }),
  mbEntry({ id: "mb-haut-ouvert", name: "Étagère ouverte", group: G_HAUT, band: "wall", color: C_HAUT, height: 35, yOffset: 185, d: 30, wMin: 30, wMax: 90, wStep: 10, wDef: 60,
    parts: (w, d) => mbOpenShelf({ w, d, h: 35, color: C_HAUT }), note: "Dimensions estimées." }),
  mbEntry({ id: "mb-haut-angle", name: "Haut d'angle en L", group: G_HAUT, band: "wall", color: C_HAUT, height: 70, yOffset: 150, d: 60, wMin: 60, wMax: 60, wDef: 60,
    parts: (w, d) => mbCornerL({ w, d, leg: 36, plinth: 0, bodyH: 70, color: C_HAUT, low: true }), note: "Dimensions estimées (branches de 36)." }),
  mbEntry({ id: "mb-fileur-haut", name: "Fileur haut", group: G_HAUT, band: "wall", color: C_HAUT, height: 41.4, yOffset: 220 - 41.4, d: 36, wMin: 5, wMax: 5, wDef: 5, note: `5 × 41,4 cm. ${N_SRC}` }),
  // --- Colonnes : caisson 207 + socle 5, profondeur 60 ---
  mbEntry({ id: "mb-col-2p", name: "Colonne 2 portes", group: G_COL, band: "floor", color: C_COL, height: MB_COL_H, d: 60, wMin: 30, wMax: 60, wStep: 10, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_COL_BODY, color: C_COL, rows: [3, 2], handle: "v" }), note: `60 × 60 × 207 cm (rangement 5 étagères, ou intégration électroménager, capacité 203,3 cm). ${N_SRC} Autres largeurs : ${N_EST}` }),
  mbEntry({ id: "mb-col-four", name: "Colonne four + micro-ondes (niche 98,5)", group: G_COL, band: "floor", color: C_COL, height: MB_COL_H, d: 60, wMin: 60, wMax: 60, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_COL_BODY, color: C_COL, rows: [35, -98.5, 68] }), note: `Colonne 60 × 60 × 207 cm pour appareils encastrés de 98,5 cm. ${N_SRC} Répartition des façades estimée.` }),
  mbEntry({ id: "mb-col-frigo", name: "Colonne réfrigérateur intégrable", group: G_COL, band: "floor", color: C_COL, height: MB_COL_H, d: 60, wMin: 60, wMax: 60, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_COL_BODY, color: C_COL, rows: [80, 98, 25] }), note: "Niche de 178 cm usuelle, estimée." }),
  mbEntry({ id: "mb-col-etroite", name: "Colonne étroite coulissante", group: G_COL, band: "floor", color: C_COL, height: MB_COL_H, d: 60, wMin: 15, wMax: 45, wStep: 5, wDef: 30,
    parts: (w, d) => mbUnit({ w, d, bodyH: MB_COL_BODY, color: C_COL, handle: "v" }), note: N_EST }),
  // --- Plans de travail et finitions ---
  mbEntry({ id: "mb-pdt-39", name: "Plan de travail stratifié ép. 3,9", group: G_FIN, band: "floor", color: "#d9d6cf", height: 3.9, yOffset: MB_BAS_H, d: 60, dMin: 60, dMax: 90, dStep: 5, wMin: 100, wMax: 300, wStep: 10, wDef: 180, roundable: true,
    note: `Stratifié 3,9 cm (180 × 90 cm publié). ${N_SRC} Posé sur caisson + socle (87,8 cm) : dessus à 91,7 cm.` }),
  mbEntry({ id: "mb-pdt-18", name: "Plan de travail ép. 1,8 (gorge)", group: G_FIN, band: "floor", color: "#d9d6cf", height: 1.8, yOffset: MB_BAS_H, d: 60.5, wMin: 100, wMax: 300, wStep: 10, wDef: 270, roundable: true,
    note: `Plan à gorge 1,8 cm (277 × 60,5 et 156,5 × 60,5 cm publiés). ${N_SRC}` }),
  mbEntry({ id: "mb-joue", name: "Joue de finition bas", group: G_FIN, band: "floor", color: C_BAS, height: 90.3, d: 60.5, wMin: 1.8, wMax: 1.8, wDef: 1.8, note: `Joue 60,5 × 90,3 cm, ép. 1,8 cm. ${N_SRC}` }),
];

// --- Dressing / rangements : caissons génériques (cotes courantes, non issues d'un catalogue constructeur) ---
const G_DR = "Dressing — Caissons", C_DR = "#e3ded3", N_DR = "Caisson générique aux cotes courantes (estimées) : largeur et profondeur libres.";
// Caisson ouvert : fond, deux montants, dessus, dessous et tablettes régulières.
function drShelfUnit({ w, d, h, shelves, color }) {
  const t = 1.8, parts = [mbBox(0, 0, -d / 2 + 0.8, w, h, 1.6, MB_BODY), mbBox(-w / 2 + t / 2, 0, 0, t, h, d, color), mbBox(w / 2 - t / 2, 0, 0, t, h, d, color)];
  for (let i = 0; i <= shelves + 1; i++) parts.push(mbBox(0, i * ((h - t) / (shelves + 1)), 0, w - 2 * t, t, d, color));
  return parts;
}
// Penderie ouverte : montants, dessus, tablette haute et tringle.
function drHanging({ w, d, h, color }) {
  const t = 1.8, parts = [mbBox(0, 0, -d / 2 + 0.8, w, h, 1.6, MB_BODY), mbBox(-w / 2 + t / 2, 0, 0, t, h, d, color), mbBox(w / 2 - t / 2, 0, 0, t, h, d, color)];
  parts.push(mbBox(0, h - t, 0, w - 2 * t, t, d, color), mbBox(0, h - 30, 0, w - 2 * t, t, d, color));
  parts.push(mbBox(0, h - 32, 0, w - 2 * t, 2.5, 2.5, MB_HANDLE));
  return parts;
}
const drEntry = (o) => mbEntry({ group: G_DR, band: "floor", color: C_DR, wStep: 5, ...o });
const DRESSING_CATALOG = [
  drEntry({ id: "dr-commode-3t", name: "Commode 3 tiroirs", height: 85, d: 50, dMin: 35, dMax: 65, wMin: 60, wMax: 160, wDef: 100,
    parts: (w, d) => mbUnit({ w, d, plinth: 8, bodyH: 77, color: C_DR, rows: [1, 1, 1], handle: "h" }), note: `85 cm de haut. ${N_DR}` }),
  drEntry({ id: "dr-commode-4t", name: "Commode haute 4 tiroirs", height: 105, d: 50, dMin: 35, dMax: 65, wMin: 50, wMax: 120, wDef: 80,
    parts: (w, d) => mbUnit({ w, d, plinth: 8, bodyH: 97, color: C_DR, rows: [1, 1, 1, 1], handle: "h" }), note: `105 cm de haut. ${N_DR}` }),
  drEntry({ id: "dr-bas-portes", name: "Caisson bas à portes", height: 85, d: 50, dMin: 35, dMax: 65, wMin: 40, wMax: 160, wDef: 100,
    parts: (w, d) => mbUnit({ w, d, plinth: 8, bodyH: 77, color: C_DR, cols: w >= 70 ? 2 : 1 }), note: `85 cm de haut. ${N_DR}` }),
  drEntry({ id: "dr-colonne-portes", name: "Caisson haut à portes", height: 200, d: 60, dMin: 35, dMax: 65, wMin: 40, wMax: 120, wDef: 80,
    parts: (w, d) => mbUnit({ w, d, plinth: 5, bodyH: 195, color: C_DR, cols: w >= 70 ? 2 : 1 }), note: `200 cm de haut. ${N_DR}` }),
  drEntry({ id: "dr-colonne-tiroirs", name: "Caisson haut à tiroirs", height: 200, d: 60, dMin: 35, dMax: 65, wMin: 40, wMax: 120, wDef: 60,
    parts: (w, d) => mbUnit({ w, d, plinth: 5, bodyH: 195, color: C_DR, rows: [1, 1, 1, 1, 1, 1], handle: "h" }), note: `200 cm de haut. ${N_DR}` }),
  drEntry({ id: "dr-etageres", name: "Caisson ouvert à étagères", height: 200, d: 40, dMin: 25, dMax: 60, wMin: 30, wMax: 120, wDef: 60,
    parts: (w, d) => drShelfUnit({ w, d, h: 200, shelves: 5, color: C_DR }), note: `200 cm de haut, 5 tablettes. ${N_DR}` }),
  drEntry({ id: "dr-penderie", name: "Penderie ouverte (tringle)", height: 200, d: 55, dMin: 50, dMax: 65, wMin: 50, wMax: 160, wDef: 100,
    parts: (w, d) => drHanging({ w, d, h: 200, color: C_DR }), note: `200 cm de haut, tringle à 168 cm. ${N_DR}` }),
  drEntry({ id: "dr-haut", name: "Surmeuble de dressing", band: "wall", height: 40, yOffset: 200, d: 60, dMin: 35, dMax: 65, wMin: 40, wMax: 160, wDef: 80,
    parts: (w, d) => mbUnit({ w, d, plinth: 0, bodyH: 40, color: C_DR, cols: w >= 70 ? 2 : 1 }), note: `40 cm de haut, posé à 200 cm. ${N_DR}` }),
  drEntry({ id: "dr-banquette-coffre", name: "Banquette coffre", height: 47, d: 45, dMin: 35, dMax: 60, wMin: 60, wMax: 250, wDef: 120,
    parts: (w, d) => mbUnit({ w, d, plinth: 4, bodyH: 36, color: C_DR, cols: w >= 100 ? 2 : 1, handle: "h" }).concat(mbBox(0, 40, 0, w, 7, d, "#6f8fa8")),
    note: `Banquette de rangement avec façades et assise rembourrée (47 cm). ${N_DR}` }),
];

const CATALOG = [
  // --- Cuisine — Meubles ---
  { id: "base-cabinet", name: "Meuble bas", group: "Cuisine — Meubles", band: "floor", symbol: null, color: "#3b6ea5", height: 85, yOffset: 0, depthMin: 60, depthMax: 60, depthStep: 0, defaultDepth: 60, widthMin: 30, widthMax: 120, widthStep: 5, defaultWidth: 60 },
  { id: "drawer-unit", name: "Bloc tiroirs", group: "Cuisine — Meubles", band: "floor", symbol: null, color: "#4a7fb5", height: 85, yOffset: 0, depthMin: 60, depthMax: 60, depthStep: 0, defaultDepth: 60, widthMin: 30, widthMax: 90, widthStep: 5, defaultWidth: 45 },
  { id: "corner-base", name: "Meuble d'angle bas", group: "Cuisine — Meubles", band: "floor", symbol: null, color: "#355d82", height: 85, yOffset: 0, depthMin: 60, depthMax: 60, depthStep: 0, defaultDepth: 60, widthMin: 90, widthMax: 90, widthStep: 0, defaultWidth: 90 },
  { id: "tall-cabinet", name: "Colonne", group: "Cuisine — Meubles", band: "floor", symbol: null, color: "#2f4d6b", height: 200, yOffset: 0, depthMin: 60, depthMax: 60, depthStep: 0, defaultDepth: 60, widthMin: 30, widthMax: 60, widthStep: 5, defaultWidth: 45 },
  { id: "wall-cabinet", name: "Meuble haut", group: "Cuisine — Meubles", band: "wall", symbol: null, color: "#6a8caf", height: 70, yOffset: 140, depthMin: 35, depthMax: 35, depthStep: 0, defaultDepth: 35, widthMin: 30, widthMax: 100, widthStep: 5, defaultWidth: 60 },
  // --- Cuisine — Électroménager ---
  { id: "sink", name: "Évier", group: "Cuisine — Électroménager", band: "floor", symbol: "sink", color: "#dfe8ee", height: 10, yOffset: 78, depthMin: 50, depthMax: 60, depthStep: 5, defaultDepth: 55, widthMin: 50, widthMax: 120, widthStep: 5, defaultWidth: 80 },
  { id: "stove", name: "Plaque à induction", group: "Cuisine — Électroménager", band: "floor", symbol: "stove", color: "#20242b", height: 8, yOffset: 80, depthMin: 50, depthMax: 65, depthStep: 5, defaultDepth: 55, widthMin: 30, widthMax: 90, widthStep: 30, defaultWidth: 60 },
  { id: "fridge", name: "Réfrigérateur", group: "Cuisine — Électroménager", band: "floor", symbol: "fridge", color: "#e7edf1", height: 190, yOffset: 0, depthMin: 50, depthMax: 60, depthStep: 5, defaultDepth: 60, widthMin: 60, widthMax: 90, widthStep: 5, defaultWidth: 60 },
  { id: "dishwasher", name: "Lave-vaisselle", group: "Cuisine — Électroménager", band: "floor", symbol: "dishwasher", color: "#4a7fb5", height: 85, yOffset: 0, depthMin: 60, depthMax: 60, depthStep: 0, defaultDepth: 60, widthMin: 60, widthMax: 60, widthStep: 0, defaultWidth: 60 },
  // --- Réseaux ---
  { id: "radiator", name: "Radiateur", group: "Réseaux", band: "wall", symbol: "radiator", color: "#f4f4f2", parts: (w, d) => radiatorParts(w, d, 60), height: 60, yOffset: 12, depthMin: 8, depthMax: 16, depthStep: 1, defaultDepth: 10, widthMin: 30, widthMax: 300, widthStep: 10, defaultWidth: 100, note: "Radiateur à panneaux : largeur libre, hauteur de fixation réglable." },
  { id: "towel-radiator", name: "Radiateur sèche-serviettes", group: "Réseaux", band: "wall", symbol: "radiator", color: "#f4f4f2", parts: (w, d) => towelRadiatorParts(w, d, 150), height: 150, yOffset: 20, depthMin: 8, depthMax: 15, depthStep: 1, defaultDepth: 10, widthMin: 40, widthMax: 80, widthStep: 5, defaultWidth: 50, note: "Sèche-serviettes vertical : hauteur de fixation réglable." },
  { id: "faucet-kitchen", name: "Mitigeur d'évier (col de cygne)", group: "Robinetterie", band: "floor", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => faucetParts(w, d, 30), height: 30, yOffset: 89, depthMin: 14, depthMax: 30, depthStep: 1, defaultDepth: 22, widthMin: 5, widthMax: 20, widthStep: 1, defaultWidth: 8, note: "Posé sur le plan de travail (89 cm) : hauteur de fixation réglable." },
  { id: "faucet-basin", name: "Mitigeur de lavabo", group: "Robinetterie", band: "floor", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => faucetParts(w, d, 18), height: 18, yOffset: 85, depthMin: 10, depthMax: 20, depthStep: 1, defaultDepth: 14, widthMin: 4, widthMax: 15, widthStep: 1, defaultWidth: 6, note: "Posé sur le meuble vasque (85 cm)." },
  { id: "faucet-bath", name: "Robinet de baignoire", group: "Robinetterie", band: "floor", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => bathFaucetParts(w, d, 22), height: 22, yOffset: 55, depthMin: 10, depthMax: 20, depthStep: 1, defaultDepth: 14, widthMin: 15, widthMax: 40, widthStep: 1, defaultWidth: 22, note: "Posé sur le bord de baignoire (55 cm)." },
  { id: "shower-column", name: "Colonne de douche", group: "Robinetterie", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => showerColumnParts(w, d, 130), height: 130, yOffset: 90, depthMin: 25, depthMax: 50, depthStep: 1, defaultDepth: 35, widthMin: 15, widthMax: 40, widthStep: 1, defaultWidth: 25, note: "Colonne avec pommeau fixe, mitigeur et douchette : hauteur de fixation du haut réglable." },
  { id: "shower-mixer", name: "Mitigeur de douche mural", group: "Robinetterie", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => wallMixerParts(w, d, 18), height: 18, yOffset: 100, depthMin: 6, depthMax: 12, depthStep: 1, defaultDepth: 8, widthMin: 12, widthMax: 24, widthStep: 1, defaultWidth: 16 },
  { id: "rain-head", name: "Pommeau de pluie", group: "Robinetterie", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => rainHeadParts(w, d, 8), height: 8, yOffset: 205, depthMin: 25, depthMax: 60, depthStep: 1, defaultDepth: 40, widthMin: 15, widthMax: 50, widthStep: 1, defaultWidth: 25 },
  { id: "hand-shower", name: "Douchette sur support", group: "Robinetterie", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => handShowerParts(w, d, 26), height: 26, yOffset: 110, depthMin: 6, depthMax: 12, depthStep: 1, defaultDepth: 9, widthMin: 6, widthMax: 12, widthStep: 1, defaultWidth: 8 },
  { id: "outlet", name: "Prise électrique", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => outletParts(w, 8, d, "single"), height: 8, yOffset: 30, depthMin: 1, depthMax: 4, depthStep: 1, defaultDepth: 2, widthMin: 6, widthMax: 10, widthStep: 1, defaultWidth: 8, note: "Hauteur de fixation réglable (30 cm par défaut, 110 cm au-dessus d'un plan de travail)." },
  { id: "outlet-double", name: "Prise double", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => outletParts(w, 8, d, "double"), height: 8, yOffset: 30, depthMin: 1, depthMax: 4, depthStep: 1, defaultDepth: 2, widthMin: 12, widthMax: 16, widthStep: 1, defaultWidth: 14 },
  { id: "outlet-worktop", name: "Prise plan de travail", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => outletParts(w, 8, d, "double"), height: 8, yOffset: 110, depthMin: 1, depthMax: 4, depthStep: 1, defaultDepth: 2, widthMin: 12, widthMax: 16, widthStep: 1, defaultWidth: 14, note: "Prise double à 110 cm (au-dessus du plan de travail)." },
  { id: "outlet-32a", name: "Prise 32 A (cuisson)", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => outletParts(w, 10, d, "p32"), height: 10, yOffset: 40, depthMin: 1, depthMax: 5, depthStep: 1, defaultDepth: 3, widthMin: 8, widthMax: 14, widthStep: 1, defaultWidth: 10 },
  { id: "outlet-rj45", name: "Prise RJ45 / TV", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => outletParts(w, 8, d, "rj45"), height: 8, yOffset: 30, depthMin: 1, depthMax: 4, depthStep: 1, defaultDepth: 2, widthMin: 6, widthMax: 10, widthStep: 1, defaultWidth: 8 },
  { id: "switch", name: "Interrupteur", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => outletParts(w, 8, d, "switch"), height: 8, yOffset: 105, depthMin: 1, depthMax: 4, depthStep: 1, defaultDepth: 2, widthMin: 6, widthMax: 10, widthStep: 1, defaultWidth: 8 },
  { id: "panel", name: "Tableau électrique", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => panelParts(w, 45, d), height: 45, yOffset: 130, depthMin: 8, depthMax: 20, depthStep: 1, defaultDepth: 12, widthMin: 20, widthMax: 60, widthStep: 1, defaultWidth: 30 },
  { id: "gas", name: "Arrivée de gaz", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => gasParts(d), height: 8, yOffset: 40, depthMin: 6, depthMax: 20, depthStep: 1, defaultDepth: 10, widthMin: 6, widthMax: 10, widthStep: 1, defaultWidth: 8 },
  { id: "drain-wall", name: "Évacuation murale", group: "Réseaux", band: "wall", symbol: null, color: "#c9cdd2", mounted: true, parts: (w, d) => wallDrainParts(w, d), height: 9, yOffset: 50, depthMin: 4, depthMax: 15, depthStep: 1, defaultDepth: 8, widthMin: 4, widthMax: 10, widthStep: 1, defaultWidth: 6, note: "Évacuation d'eau (lave-linge, lave-vaisselle) : hauteur de fixation réglable." },
  { id: "drain-floor", name: "Évacuation de sol", group: "Réseaux", band: "floor", symbol: null, color: "#c9cdd2", parts: (w, d) => floorDrainParts(w, d), height: 1.4, yOffset: 0, depthMin: 8, depthMax: 100, depthStep: 1, defaultDepth: 12, widthMin: 8, widthMax: 100, widthStep: 1, defaultWidth: 12, note: "Siphon de sol (douche à l'italienne : allonger la largeur pour une bonde linéaire)." },
  { id: "water-point", name: "Point d'eau", group: "Réseaux", band: "floor", symbol: "water", color: "#4a90b8", height: 5, yOffset: 60, depthMin: 10, depthMax: 10, depthStep: 0, defaultDepth: 10, widthMin: 10, widthMax: 10, widthStep: 0, defaultWidth: 10 },
  // --- Ouvertures ---
  { id: "door", name: "Porte", group: "Ouvertures", band: "opening", symbol: "door", parts: (w, d) => doorParts(w, d, 200), color: "#eef3f6", height: 200, yOffset: 0, depthMin: 8, depthMax: 8, depthStep: 0, defaultDepth: 8, widthMin: 60, widthMax: 100, widthStep: 5, defaultWidth: 80 },
  { id: "double-door", name: "Porte double", group: "Ouvertures", band: "opening", symbol: "doubledoor", parts: (w, d) => doubleDoorParts(w, d, 200), color: "#eef3f6", height: 200, yOffset: 0, depthMin: 8, depthMax: 8, depthStep: 0, defaultDepth: 8, widthMin: 100, widthMax: 180, widthStep: 10, defaultWidth: 140 },
  { id: "door-frame", name: "Porte sans vantail (montant seul)", group: "Ouvertures", band: "opening", symbol: "doorframe", parts: (w, d) => doorFrameParts(w, d, 200), color: "#eef3f6", height: 200, yOffset: 0, depthMin: 8, depthMax: 8, depthStep: 0, defaultDepth: 8, widthMin: 60, widthMax: 100, widthStep: 5, defaultWidth: 80, note: "Passage avec huisserie (montants + traverse), sans porte." },
  { id: "double-door-frame", name: "Porte double sans vantaux (montant seul)", group: "Ouvertures", band: "opening", symbol: "doorframe", parts: (w, d) => doorFrameParts(w, d, 200), color: "#eef3f6", height: 200, yOffset: 0, depthMin: 8, depthMax: 8, depthStep: 0, defaultDepth: 8, widthMin: 100, widthMax: 180, widthStep: 10, defaultWidth: 140, note: "Grand passage avec huisserie (montants + traverse), sans portes." },
  { id: "window", name: "Fenêtre", group: "Ouvertures", band: "opening", symbol: "window", parts: (w, d) => windowParts(w, d, 120), color: "#eef3f6", height: 120, yOffset: 90, depthMin: 8, depthMax: 8, depthStep: 0, defaultDepth: 8, widthMin: 40, widthMax: 180, widthStep: 10, defaultWidth: 100 },
  { id: "bay-window", name: "Baie vitrée", group: "Ouvertures", band: "opening", symbol: "bay", parts: (w, d) => bayParts(w, d, 220), color: "#cfe8f0", height: 220, yOffset: 0, depthMin: 8, depthMax: 8, depthStep: 0, defaultDepth: 8, widthMin: 120, widthMax: 300, widthStep: 10, defaultWidth: 180 },
  { id: "shower-screen", name: "Paroi de douche", group: "Ouvertures", band: "opening", symbol: "glasswall", parts: (w, d) => glassScreenParts(w, d, 200), color: "#cfe8f0", height: 200, yOffset: 0, depthMin: 6, depthMax: 6, depthStep: 0, defaultDepth: 6, widthMin: 70, widthMax: 140, widthStep: 10, defaultWidth: 90 },
  // --- Salle de bain ---
  { id: "bathtub", parts: bathtubParts, name: "Baignoire", group: "Salle de bain", band: "floor", symbol: "bathtub", color: "#dfe8ee", height: 55, yOffset: 0, depthMin: 70, depthMax: 80, depthStep: 5, defaultDepth: 70, widthMin: 150, widthMax: 180, widthStep: 10, defaultWidth: 170 },
  { id: "shower-tray", name: "Bac de douche", group: "Salle de bain", band: "floor", symbol: "showertray", color: "#dfe8ee", height: 5, yOffset: 0, depthMin: 80, depthMax: 100, depthStep: 10, defaultDepth: 90, widthMin: 80, widthMax: 100, widthStep: 10, defaultWidth: 90 },
  { id: "toilet", parts: toiletParts, name: "WC", group: "Salle de bain", band: "floor", symbol: "toilet", color: "#eef3f6", height: 80, yOffset: 0, depthMin: 40, depthMax: 45, depthStep: 5, defaultDepth: 42, widthMin: 35, widthMax: 40, widthStep: 5, defaultWidth: 38 },
  { id: "vanity", parts: vanityParts, name: "Meuble vasque", group: "Salle de bain", band: "floor", symbol: "sink", color: "#dfe8ee", height: 85, yOffset: 0, depthMin: 45, depthMax: 55, depthStep: 5, defaultDepth: 50, widthMin: 60, widthMax: 120, widthStep: 10, defaultWidth: 80 },
  // --- Séjour / Chambre ---
  { id: "sofa", name: "Canapé", group: "Séjour / Chambre", band: "floor", symbol: "sofa", color: "#7c9473", parts: (w, d) => sofaParts(w, d, "#7c9473"), height: 85, yOffset: 0, depthMin: 85, depthMax: 95, depthStep: 5, defaultDepth: 90, widthMin: 140, widthMax: 280, widthStep: 10, defaultWidth: 200 },
  { id: "armchair", name: "Fauteuil", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#7c9473", parts: (w, d) => sofaParts(w, d, "#7c9473"), height: 85, yOffset: 0, depthMin: 80, depthMax: 80, depthStep: 0, defaultDepth: 80, widthMin: 75, widthMax: 90, widthStep: 5, defaultWidth: 80 },
  { id: "coffee-table", name: "Table basse", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#b98a52", parts: (w, d) => coffeeTableParts(w, d, "#b98a52"), height: 40, yOffset: 0, depthMin: 60, depthMax: 90, depthStep: 10, defaultDepth: 80, widthMin: 90, widthMax: 120, widthStep: 10, defaultWidth: 100, roundable: true },
  { id: "round-table", name: "Table ronde", group: "Séjour / Chambre", band: "floor", symbol: null, round: true, color: "#b98a52", parts: (w, d) => roundTableParts(w, d, "#b98a52", 75), height: 75, yOffset: 0, depthMin: 60, depthMax: 200, depthStep: 10, defaultDepth: 110, widthMin: 60, widthMax: 200, widthStep: 10, defaultWidth: 110, note: "Plateau circulaire (ovale si largeur ≠ profondeur) sur pied central." },
  { id: "round-coffee-table", name: "Table basse ronde", group: "Séjour / Chambre", band: "floor", symbol: null, round: true, color: "#b98a52", parts: (w, d) => roundTableParts(w, d, "#b98a52", 40), height: 40, yOffset: 0, depthMin: 40, depthMax: 120, depthStep: 10, defaultDepth: 80, widthMin: 40, widthMax: 120, widthStep: 10, defaultWidth: 80 },
  { id: "table", parts: (w, d) => tableParts(w, d, "#b98a52"), name: "Table", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#b98a52", height: 75, yOffset: 0, depthMin: 70, depthMax: 100, depthStep: 10, defaultDepth: 80, widthMin: 100, widthMax: 220, widthStep: 10, defaultWidth: 140, roundable: true },
  { id: "chair", name: "Chaise", group: "Séjour / Chambre", band: "floor", symbol: "chair", color: "#7c9473", height: 90, yOffset: 0, parts: (w, d) => chairParts(w, d, "#7c9473"), depthMin: 45, depthMax: 45, depthStep: 0, defaultDepth: 45, widthMin: 45, widthMax: 45, widthStep: 0, defaultWidth: 45 },
  { id: "bed", parts: (w, d) => bedParts(w, d, "#8a7f9e"), name: "Lit", group: "Séjour / Chambre", band: "floor", symbol: "bed", color: "#8a7f9e", height: 100, yOffset: 0, depthMin: 190, depthMax: 200, depthStep: 10, defaultDepth: 200, widthMin: 90, widthMax: 180, widthStep: 10, defaultWidth: 140 },
  { id: "nightstand", parts: (w, d) => mbUnit({ w, d, plinth: 6, bodyH: 44, color: "#8a7f9e", rows: [1, 1], handle: "h" }), name: "Chevet", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#8a7f9e", height: 50, yOffset: 0, depthMin: 35, depthMax: 40, depthStep: 5, defaultDepth: 38, widthMin: 35, widthMax: 45, widthStep: 5, defaultWidth: 40 },
  { id: "wardrobe", parts: wardrobeParts, name: "Armoire", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#5a6b7a", height: 200, yOffset: 0, depthMin: 55, depthMax: 60, depthStep: 5, defaultDepth: 58, widthMin: 80, widthMax: 200, widthStep: 10, defaultWidth: 120 },
  { id: "dresser", parts: (w, d) => mbUnit({ w, d, plinth: 8, bodyH: 77, color: "#5a6b7a", rows: [1, 1, 1], handle: "h" }), name: "Commode", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#5a6b7a", height: 85, yOffset: 0, depthMin: 45, depthMax: 50, depthStep: 5, defaultDepth: 48, widthMin: 80, widthMax: 140, widthStep: 10, defaultWidth: 100 },
  { id: "buffet", parts: (w, d) => mbUnit({ w, d, plinth: 8, bodyH: 77, color: "#5a6b7a", cols: Math.max(2, Math.round(w / 50)), handle: "v" }), name: "Buffet", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#5a6b7a", height: 85, yOffset: 0, depthMin: 45, depthMax: 50, depthStep: 5, defaultDepth: 48, widthMin: 120, widthMax: 200, widthStep: 10, defaultWidth: 160 },
  { id: "desk", parts: (w, d) => deskParts(w, d, "#6a8caf"), name: "Bureau", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#6a8caf", height: 75, yOffset: 0, depthMin: 60, depthMax: 70, depthStep: 5, defaultDepth: 65, widthMin: 100, widthMax: 160, widthStep: 10, defaultWidth: 120 },
  { id: "tv", parts: (w, d) => tvParts(w, d, 55), name: "Télévision", group: "Séjour / Chambre", band: "wall", symbol: null, color: "#20242b", height: 55, yOffset: 100, depthMin: 6, depthMax: 6, depthStep: 0, defaultDepth: 6, widthMin: 80, widthMax: 160, widthStep: 10, defaultWidth: 110 },
  { id: "rug", name: "Tapis", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#c8b8a0", parts: (w, d) => rugParts(w, d, "#c8b8a0"), height: 1.5, yOffset: 0, depthMin: 50, depthMax: 400, depthStep: 10, defaultDepth: 140, widthMin: 50, widthMax: 500, widthStep: 10, defaultWidth: 200, roundable: true },
  { id: "bookcase", name: "Bibliothèque", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#c9a26a", parts: (w, d) => drShelfUnit({ w, d, h: 200, shelves: 5, color: "#c9a26a" }), height: 200, yOffset: 0, depthMin: 25, depthMax: 45, depthStep: 5, defaultDepth: 32, widthMin: 40, widthMax: 200, widthStep: 10, defaultWidth: 90 },
  { id: "pouf", name: "Pouf", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#a8805a", parts: (w, d) => [mbBox(0, 0, 0, w, 36, d, "#a8805a"), mbBox(0, 36, 0, w - 4, 4, d - 4, "#bf966d")], height: 40, yOffset: 0, depthMin: 30, depthMax: 80, depthStep: 5, defaultDepth: 45, widthMin: 30, widthMax: 80, widthStep: 5, defaultWidth: 45 },
  { id: "floor-lamp", name: "Lampadaire", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#f2e8cf", parts: floorLampParts, height: 158, yOffset: 0, depthMin: 25, depthMax: 45, depthStep: 5, defaultDepth: 35, widthMin: 25, widthMax: 45, widthStep: 5, defaultWidth: 35 },
  { id: "pendant", name: "Suspension", group: "Séjour / Chambre", band: "wall", symbol: null, color: "#f2e8cf", parts: (w, d) => pendantParts(w, d, 60), height: 60, yOffset: 180, depthMin: 20, depthMax: 80, depthStep: 5, defaultDepth: 40, widthMin: 20, widthMax: 80, widthStep: 5, defaultWidth: 40, note: "Luminaire suspendu : hauteur de fixation = point d'accroche au plafond." },
  { id: "plant", name: "Plante en pot", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#4f7d45", parts: plantParts, height: 125, yOffset: 0, depthMin: 25, depthMax: 80, depthStep: 5, defaultDepth: 40, widthMin: 25, widthMax: 80, widthStep: 5, defaultWidth: 40 },
  { id: "mirror", name: "Miroir mural", group: "Séjour / Chambre", band: "wall", symbol: null, color: "#cfe0ea", parts: (w, d) => mirrorParts(w, d, 150), height: 150, yOffset: 20, depthMin: 3, depthMax: 3, depthStep: 0, defaultDepth: 3, widthMin: 30, widthMax: 200, widthStep: 10, defaultWidth: 60 },
  { id: "washer", name: "Lave-linge", group: "Salle de bain", band: "floor", symbol: null, color: "#f4f4f2", parts: washerParts, height: 85, yOffset: 0, depthMin: 45, depthMax: 65, depthStep: 5, defaultDepth: 60, widthMin: 55, widthMax: 65, widthStep: 5, defaultWidth: 60 },
  { id: "worktop", name: "Plan de travail", group: "Cuisine — Meubles", band: "floor", symbol: null, color: "#c9a26a", height: 4, yOffset: 85, depthMin: 40, depthMax: 90, depthStep: 5, defaultDepth: 60, widthMin: 60, widthMax: 300, widthStep: 10, defaultWidth: 200, roundable: true },
  { id: "shelf", name: "Étagère", group: "Cuisine — Meubles", band: "wall", symbol: null, color: "#c9a26a", height: 2.5, yOffset: 150, depthMin: 10, depthMax: 60, depthStep: 5, defaultDepth: 25, widthMin: 20, widthMax: 300, widthStep: 10, defaultWidth: 80, note: "Planche murale : largeur, profondeur et hauteur de fixation libres." },
  { id: "glass-partition", name: "Paroi vitrée toute hauteur", group: "Ouvertures", band: "opening", symbol: "glasswall", fullHeight: true, parts: (w, d) => glassPartitionParts(w, d, 240), color: "#cfe8f0", height: 240, yOffset: 0, depthMin: 4, depthMax: 10, depthStep: 1, defaultDepth: 5, widthMin: 40, widthMax: 600, widthStep: 10, defaultWidth: 150, note: "Cloison vitrée du sol au plafond (hauteur de la pièce), avec montants et meneaux." },
  { id: "coat-rack", name: "Porte-manteau mural", group: "Séjour / Chambre", band: "wall", symbol: null, color: "#b98a52", parts: coatRackWallParts, height: 10, yOffset: 160, depthMin: 8, depthMax: 12, depthStep: 1, defaultDepth: 9, widthMin: 20, widthMax: 200, widthStep: 10, defaultWidth: 80, note: "Planche avec patères : hauteur de fixation réglable." },
  { id: "coat-stand", name: "Porte-manteau sur pied", group: "Séjour / Chambre", band: "floor", symbol: null, color: "#6a5a45", parts: coatRackStandParts, height: 170, yOffset: 0, depthMin: 30, depthMax: 50, depthStep: 5, defaultDepth: 40, widthMin: 30, widthMax: 50, widthStep: 5, defaultWidth: 40 },
  { id: "banquette", name: "Banquette", group: "Cuisine — Meubles", band: "floor", symbol: null, color: "#6f8fa8", height: 45, yOffset: 0, depthMin: 40, depthMax: 60, depthStep: 5, defaultDepth: 50, widthMin: 60, widthMax: 300, widthStep: 10, defaultWidth: 150, roundable: true },
  ...MOBALPA_CATALOG,
  ...DRESSING_CATALOG,
];
const catalogById = Object.fromEntries(CATALOG.map((c) => [c.id, c]));
const GROUPS = ["Cuisine — Meubles", "Cuisine — Électroménager", "Robinetterie", G_BAS, G_HAUT, G_COL, G_FIN, G_DR, "Réseaux", "Ouvertures", "Salle de bain", "Séjour / Chambre"];
const PLAN_GROUPS = ["Ouvertures", "Réseaux"];
const FURNITURE_GROUPS = GROUPS.filter((g) => !PLAN_GROUPS.includes(g));
const isPlanEntry = (entry) => PLAN_GROUPS.includes(entry.group);

const DEFAULT_VERTICES = [
  { x: 280, y: -140 }, { x: 460, y: -140 }, { x: 460, y: 320 },
  { x: 0, y: 320 }, { x: 0, y: 0 }, { x: 280, y: 0 },
];

// Sens de parcours attendu par roomEdges (normales vers l'extérieur) : aire signée positive (y vers le bas).
function orientRoom(v) {
  let s = 0;
  v.forEach((a, i) => { const b = v[(i + 1) % v.length]; s += a.x * b.y - b.x * a.y; });
  return s < 0 ? [...v].reverse() : v;
}
// Pièce « toute faite » : rectangle L × P, ou L entaillé d'une découpe a × b dans un coin (no, ne, so, se).
function shapeVertices({ kind, w, d, a, b, corner }, ox = 0, oy = 0) {
  const W = Math.max(20, w), D = Math.max(20, d), A = Math.min(Math.max(10, a), W - 10), B = Math.min(Math.max(10, b), D - 10);
  const P = (x, y) => ({ x: ox + x, y: oy + y });
  if (kind === "L") {
    if (corner === "nw") return [P(A, 0), P(W, 0), P(W, D), P(0, D), P(0, B), P(A, B)];
    if (corner === "se") return [P(0, 0), P(W, 0), P(W, D - B), P(W - A, D - B), P(W - A, D), P(0, D)];
    if (corner === "sw") return [P(0, 0), P(W, 0), P(W, D), P(A, D), P(A, D - B), P(0, D - B)];
    return [P(0, 0), P(W - A, 0), P(W - A, B), P(W, B), P(W, D), P(0, D)];
  }
  return [P(0, 0), P(W, 0), P(W, D), P(0, D)];
}

// Revêtement de sol par défaut d'une pièce — "none" = pas de motif (sol blanc uni).
const DEFAULT_WALL = "#ece6dc";
const DEFAULT_FLOOR = { type: "none", size: 15, size2: 90, color: "#d9c39a", colorAlt: "#c9ad7a", rotation: 0 };
const FLOOR_TYPES = [
  { id: "none", name: "Aucun (sol uni)" },
  { id: "parquet-droit", name: "Parquet — lames droites" },
  { id: "parquet-batonrompu", name: "Parquet — bâton rompu" },
  { id: "carrelage-quadrillage", name: "Carrelage — quadrillage" },
  { id: "carrelage-damier", name: "Carrelage — damier" },
  { id: "carrelage-hexagone", name: "Carrelage — hexagones" },
];

// ---------------------------------------------------------------------------
// Helpers génériques
// ---------------------------------------------------------------------------
function pad2(n) { return String(n).padStart(2, "0"); }
function timestamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}
// Date de déploiement (injectée au build par vite.config.js), affichée à côté du titre.
const BUILD_LABEL = typeof __BUILD_DATE__ === "string"
  ? "v. " + new Date(__BUILD_DATE__).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
  : "dev";
function uid() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

function shoelaceAreaM2(vertices) {
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.round((Math.abs(sum) / 2 / 10000) * 100) / 100;
}
// Segments d'une pièce, uniquement pour l'affichage des cotes — plus aucune
// logique de placement n'en dépend (les objets ne sont plus rattachés aux murs).
function roomEdges(vertices) {
  return vertices.map((A, i) => {
    const B = vertices[(i + 1) % vertices.length];
    const normal = { x: (B.y - A.y), y: -(B.x - A.x) };
    const len = Math.hypot(normal.x, normal.y) || 1;
    return { A, B, normal: { x: normal.x / len, y: normal.y / len }, length: Math.round(Math.hypot(B.x - A.x, B.y - A.y)) };
  });
}

// ---------------------------------------------------------------------------
// Motifs de sol — chaque motif est une tuile répétée (rectangles + polygones),
// exprimée dans un repère local en cm, réutilisée pour le rendu SVG à l'écran,
// l'export "plan pro" et la texture appliquée en 3D.
// ---------------------------------------------------------------------------
function hexPoints(cx, cy, s) {
  const k = s * 0.8660254; // s * sqrt(3)/2
  return [[cx, cy - s], [cx + k, cy - s / 2], [cx + k, cy + s / 2], [cx, cy + s], [cx - k, cy + s / 2], [cx - k, cy - s / 2]];
}
function getFloorPatternGeometry(floor) {
  if (!floor || floor.type === "none") return null;
  const size = Math.max(2, floor.size || 15);
  const color = floor.color || DEFAULT_FLOOR.color;
  const colorAlt = floor.colorAlt || DEFAULT_FLOOR.colorAlt;
  switch (floor.type) {
    case "parquet-droit": {
      const w = size, l = Math.max(size * 1.5, floor.size2 || size * 6);
      return {
        tileWidth: l, tileHeight: w * 2, background: colorAlt,
        rects: [{ x: 0, y: 0, w: l, h: w, fill: color }, { x: 0, y: w, w: l, h: w, fill: color }],
        lines: [{ x1: 0, y1: w, x2: l, y2: w }, { x1: l / 2, y1: w, x2: l / 2, y2: 2 * w }],
      };
    }
    // Le bâton rompu (chaque lame perpendiculaire à la précédente, en zigzag
    // continu) n'est pas généré ici : voir generateHerringbonePlanks ci-dessous
    // — ce motif n'a pas de petite tuile rectangulaire qui se répète tel quel,
    // il est généré lame par lame sur toute la surface de la pièce.
    case "carrelage-quadrillage": {
      const t = size, j = Math.max(0.4, size * 0.05);
      return { tileWidth: t, tileHeight: t, background: colorAlt, rects: [{ x: j, y: j, w: t - 2 * j, h: t - 2 * j, fill: color }], lines: [] };
    }
    case "carrelage-damier": {
      const t = size;
      return {
        tileWidth: 2 * t, tileHeight: 2 * t, background: color,
        rects: [{ x: t, y: 0, w: t, h: t, fill: colorAlt }, { x: 0, y: t, w: t, h: t, fill: colorAlt }],
        lines: [],
      };
    }
    case "carrelage-hexagone": {
      const s = size / 1.6;
      const w = s * 1.7320508, h = s * 3;
      const centers = [[w / 2, s], [0, 2.5 * s], [w, 2.5 * s], [0, -0.5 * s], [w, -0.5 * s]];
      return { tileWidth: w, tileHeight: h, background: colorAlt, polygons: centers.map((c) => ({ points: hexPoints(c[0], c[1], s), fill: color })) };
    }
    default: return null;
  }
}
// --- bâton rompu : génère les lames une à une pour couvrir un rectangle donné
// (le vrai motif n'a pas de petite tuile qui se répète en grille axée x/y —
// chaque lame est perpendiculaire à la précédente et forme un zigzag continu ;
// construction vérifiée : la chaîne (l,l) avance en alternant H/V par pas de
// (l-w,w)/(w,l-w), et les chaînes voisines sont décalées de (-w,w)) ---
function generateHerringbonePlanks(w, l, minX, minY, maxX, maxY) {
  const pad = l * 1.5;
  const bx0 = minX - pad, by0 = minY - pad, bx1 = maxX + pad, by1 = maxY + pad;
  const span = (bx1 - bx0) + (by1 - by0);
  const kCount = Math.min(400, Math.ceil(span / w) + 3);
  const steps = Math.min(400, Math.ceil((2 * span) / Math.max(1, l - w)) + 8);
  const planks = [];
  for (let k = -kCount; k <= kCount; k++) {
    let x = bx0 - w * k, y = by0 + w * k;
    let horizontal = true;
    for (let i = 0; i < steps; i++) {
      const rw = horizontal ? l : w, rh = horizontal ? w : l;
      if (x < bx1 && x + rw > bx0 && y < by1 && y + rh > by0) planks.push({ x, y, w: rw, h: rh });
      if (horizontal) { x += l - w; y += w; } else { x += w; y += l - w; }
      horizontal = !horizontal;
    }
  }
  return planks;
}
function FloorPatternDef({ id, floor }) {
  const geo = useMemo(() => getFloorPatternGeometry(floor), [floor]);
  if (!geo) return null;
  const strokeW = Math.max(0.2, (floor.size || 15) * 0.02);
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={geo.tileWidth} height={geo.tileHeight} patternTransform={`rotate(${floor.rotation || 0})`}>
      <rect x={0} y={0} width={geo.tileWidth} height={geo.tileHeight} fill={geo.background} />
      {(geo.rects || []).map((r, i) => <rect key={`r${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} stroke="rgba(0,0,0,0.22)" strokeWidth={strokeW} />)}
      {(geo.polygons || []).map((p, i) => <polygon key={`p${i}`} points={p.points.map((pt) => pt.join(",")).join(" ")} fill={p.fill} stroke="rgba(0,0,0,0.22)" strokeWidth={strokeW} />)}
      {(geo.lines || []).map((l, i) => <line key={`l${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="rgba(0,0,0,0.22)" strokeWidth={strokeW} />)}
    </pattern>
  );
}
// --- rendu du bâton rompu, pièce active (2D) : lames générées sur le
// rectangle englobant puis découpées à la forme exacte de la pièce ---
function HerringboneFloor({ floor, bounds, vertices, clipId }) {
  const w = Math.max(2, floor.size || 15), l = Math.max(w * 1.5, w * 6);
  const planks = useMemo(
    () => generateHerringbonePlanks(w, l, bounds.minX, bounds.minY, bounds.minX + bounds.w, bounds.minY + bounds.h),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w, l, bounds.minX, bounds.minY, bounds.w, bounds.h]
  );
  const cx = bounds.minX + bounds.w / 2, cy = bounds.minY + bounds.h / 2;
  const strokeW = Math.max(0.2, w * 0.05);
  return (
    <g clipPath={`url(#${clipId})`}>
      <polygon points={vertices.map((v) => `${v.x},${v.y}`).join(" ")} fill={floor.colorAlt || DEFAULT_FLOOR.colorAlt} />
      <g transform={`rotate(${floor.rotation || 0} ${cx} ${cy})`}>
        {planks.map((p, i) => (
          <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill={floor.color || DEFAULT_FLOOR.color} stroke="rgba(0,0,0,0.22)" strokeWidth={strokeW} />
        ))}
      </g>
    </g>
  );
}
function buildHerringboneSVGString(floor, clipId, vertices, minX, minY, maxX, maxY) {
  const w = Math.max(2, floor.size || 15), l = Math.max(w * 1.5, w * 6);
  const planks = generateHerringbonePlanks(w, l, minX, minY, maxX, maxY);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const strokeW = Math.max(0.2, w * 0.05);
  const color = floor.color || DEFAULT_FLOOR.color, colorAlt = floor.colorAlt || DEFAULT_FLOOR.colorAlt;
  const clipDef = `<clipPath id="${clipId}"><polygon points="${vertices.map((v) => `${v.x},${v.y}`).join(" ")}"/></clipPath>`;
  const bg = `<polygon points="${vertices.map((v) => `${v.x},${v.y}`).join(" ")}" fill="${colorAlt}"/>`;
  const planksSvg = planks.map((p) => `<rect x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${p.w.toFixed(1)}" height="${p.h.toFixed(1)}" fill="${color}" stroke="rgba(0,0,0,0.22)" stroke-width="${strokeW}"/>`).join("");
  const body = `<g clip-path="url(#${clipId})">${bg}<g transform="rotate(${floor.rotation || 0} ${cx} ${cy})">${planksSvg}</g></g>`;
  return { clipDef, body };
}
// Filtrage anisotrope maximal du GPU (mis à jour à la création du rendu 3D) : garde le motif du sol net en vue rasante.
let MAX_ANISO = 8;
// --- texture canvas (3D) construite à partir de la même géométrie que le SVG ---
function finalizeFloorTexture(canvas, tileWidthCm, tileHeightCm, rotationDeg) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if ("colorSpace" in texture) texture.colorSpace = THREE.SRGBColorSpace;
  texture.center.set(0.5, 0.5);
  texture.rotation = ((rotationDeg || 0) * Math.PI) / 180;
  texture.repeat.set(1 / (tileWidthCm / 100), 1 / (tileHeightCm / 100));
  texture.anisotropy = MAX_ANISO;
  texture.needsUpdate = true;
  return texture;
}
function buildFloorTexture(floor) {
  if (!floor || floor.type === "none" || typeof document === "undefined") return null;
  const scale = 6; // px par cm
  if (floor.type === "parquet-batonrompu") {
    // Pas de petite tuile ici (voir generateHerringbonePlanks) : on génère les
    // lames sur une zone virtuelle assez grande pour paraître continue une
    // fois répétée en 3D (léger raccord invisible au zoom d'une vue d'ensemble).
    const w = Math.max(2, floor.size || 15), l = Math.max(w * 1.5, w * 6);
    const tile = l * 4;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.max(1, Math.round(tile * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = floor.colorAlt || DEFAULT_FLOOR.colorAlt;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = floor.color || DEFAULT_FLOOR.color;
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.lineWidth = Math.max(1, w * 0.05 * scale);
    generateHerringbonePlanks(w, l, 0, 0, tile, tile).forEach((p) => {
      ctx.fillRect(p.x * scale, p.y * scale, p.w * scale, p.h * scale);
      ctx.strokeRect(p.x * scale, p.y * scale, p.w * scale, p.h * scale);
    });
    return finalizeFloorTexture(canvas, tile, tile, 0); // rotation déjà "bakée" dans les lames générées à plat ici
  }
  const geo = getFloorPatternGeometry(floor);
  if (!geo) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(geo.tileWidth * scale));
  canvas.height = Math.max(1, Math.round(geo.tileHeight * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = geo.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = Math.max(1, (floor.size || 15) * 0.02 * scale);
  (geo.rects || []).forEach((r) => { ctx.fillStyle = r.fill; ctx.fillRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale); ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale); });
  (geo.polygons || []).forEach((p) => {
    ctx.fillStyle = p.fill;
    ctx.beginPath();
    p.points.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x * scale, y * scale); else ctx.lineTo(x * scale, y * scale); });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
  (geo.lines || []).forEach((l) => { ctx.beginPath(); ctx.moveTo(l.x1 * scale, l.y1 * scale); ctx.lineTo(l.x2 * scale, l.y2 * scale); ctx.stroke(); });
  return finalizeFloorTexture(canvas, geo.tileWidth, geo.tileHeight, floor.rotation);
}
function buildFloorPatternDefString(id, floor) {
  const geo = getFloorPatternGeometry(floor);
  if (!geo) return "";
  const strokeW = Math.max(0.2, (floor.size || 15) * 0.02);
  const rectsSvg = (geo.rects || []).map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.fill}" stroke="rgba(0,0,0,0.22)" stroke-width="${strokeW}"/>`).join("");
  const polysSvg = (geo.polygons || []).map((p) => `<polygon points="${p.points.map((pt) => pt.join(",")).join(" ")}" fill="${p.fill}" stroke="rgba(0,0,0,0.22)" stroke-width="${strokeW}"/>`).join("");
  const linesSvg = (geo.lines || []).map((l) => `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="rgba(0,0,0,0.22)" stroke-width="${strokeW}"/>`).join("");
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${geo.tileWidth}" height="${geo.tileHeight}" patternTransform="rotate(${floor.rotation || 0})"><rect width="${geo.tileWidth}" height="${geo.tileHeight}" fill="${geo.background}"/>${rectsSvg}${polysSvg}${linesSvg}</pattern>`;
}
// --- géométrie d'un objet à partir de x, y, angle (tout est libre) ---
function computeItemGeometry(item, roomHeight) {
  let entry = catalogById[item.catalogId];
  if (!entry) return null;
  // Plateau réglé en hauteur (table) : on décale le plateau et on lui ajoute des pieds.
  if (typeof item.topHeight === "number" && (isWorktop(entry) || isMounted(entry))) entry = { ...entry, yOffset: Math.max(0, item.topHeight - entry.height), withLegs: isWorktop(entry) };
  if (entry.fullHeight && roomHeight > 0) { const H = roomHeight; entry = { ...entry, height: H, parts: (w, d) => glassPartitionParts(w, d, H) }; }
  const rad = ((item.angleDeg || 0) * Math.PI) / 180;
  const u = { x: Math.cos(rad), y: Math.sin(rad) };
  const v = { x: -Math.sin(rad), y: Math.cos(rad) };
  const width = item.width ?? entry.defaultWidth;
  const depth = item.depth ?? entry.defaultDepth;
  const halfW = width / 2, halfD = depth / 2;
  const corners = [
    { x: item.x - u.x * halfW - v.x * halfD, y: item.y - u.y * halfW - v.y * halfD },
    { x: item.x + u.x * halfW - v.x * halfD, y: item.y + u.y * halfW - v.y * halfD },
    { x: item.x + u.x * halfW + v.x * halfD, y: item.y + u.y * halfW + v.y * halfD },
    { x: item.x - u.x * halfW + v.x * halfD, y: item.y - u.y * halfW + v.y * halfD },
  ];
  return { ...item, catalogEntry: entry, width, depth, centerX: item.x, centerY: item.y, corners, u, v, angleRad: -rad };
}

// --- chemin d'un rectangle à coins arrondis (par coin), en repère local u/v ---
function roundedRectPathD(cx, cy, width, depth, u, v, radii, ellipse) {
  const halfW = width / 2, halfD = depth / 2;
  if (ellipse) {
    const rot = (Math.atan2(u.y, u.x) * 180) / Math.PI, P = (lx) => `${(cx + u.x * lx).toFixed(1)} ${(cy + u.y * lx).toFixed(1)}`;
    return `M ${P(-halfW)} A ${halfW} ${halfD} ${rot.toFixed(2)} 0 1 ${P(halfW)} A ${halfW} ${halfD} ${rot.toFixed(2)} 0 1 ${P(-halfW)} Z`;
  }
  const r = (radii || [0, 0, 0, 0]).map((ri) => Math.max(0, Math.min(ri, halfW, halfD)));
  const [r0, r1, r2, r3] = r;
  const L = (lx, ly) => ({ x: cx + u.x * lx + v.x * ly, y: cy + u.y * lx + v.y * ly });
  const pt = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = `M ${pt(L(-halfW + r0, -halfD))} `;
  d += `L ${pt(L(halfW - r1, -halfD))} `;
  if (r1 > 0) d += `A ${r1} ${r1} 0 0 1 ${pt(L(halfW, -halfD + r1))} `;
  d += `L ${pt(L(halfW, halfD - r2))} `;
  if (r2 > 0) d += `A ${r2} ${r2} 0 0 1 ${pt(L(halfW - r2, halfD))} `;
  d += `L ${pt(L(-halfW + r3, halfD))} `;
  if (r3 > 0) d += `A ${r3} ${r3} 0 0 1 ${pt(L(-halfW, halfD - r3))} `;
  d += `L ${pt(L(-halfW, -halfD + r0))} `;
  if (r0 > 0) d += `A ${r0} ${r0} 0 0 1 ${pt(L(-halfW + r0, -halfD))} `;
  d += "Z";
  return d;
}

// --- symboles standard : géométrie pure, réutilisée à l'écran et à l'export ---
function getSymbolShapes(item) {
  const { u, v, centerX: cx, centerY: cy, width: w, depth: d, catalogEntry: e } = item;
  const L = (lx, ly) => ({ x: cx + u.x * lx + v.x * ly, y: cy + u.y * lx + v.y * ly });
  const angleDeg = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  const shapes = [];
  switch (e.symbol) {
    case "sink": {
      const bw = w - 16, bd = d - 20;
      shapes.push({ type: "polygon", points: [L(-bw / 2, -bd / 2), L(bw / 2, -bd / 2), L(bw / 2, bd / 2), L(-bw / 2, bd / 2)] });
      const tap = L(0, -(d / 2 - 8));
      shapes.push({ type: "circle", cx: tap.x, cy: tap.y, r: 3 });
      break;
    }
    case "chair": {
      // dossier : deux traits côté arrière (-v)
      const bx = Math.max(1, w / 2 - 3);
      [-d / 2 + 3, -d / 2 + 6.5].forEach((ly) => {
        const p1 = L(-bx, ly), p2 = L(bx, ly);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "stove": {
      const r = Math.min(w, d) * 0.13;
      [[-w / 4, -d / 4], [w / 4, -d / 4], [-w / 4, d / 4], [w / 4, d / 4]].forEach(([lx, ly]) => {
        const p = L(lx, ly);
        shapes.push({ type: "circle", cx: p.x, cy: p.y, r });
      });
      break;
    }
    case "fridge": {
      const r = Math.min(w, d) / 2 - 6;
      [0, 60, 120].forEach((deg) => {
        const rad = (deg * Math.PI) / 180;
        const p1 = L(-r * Math.cos(rad), -r * Math.sin(rad));
        const p2 = L(r * Math.cos(rad), r * Math.sin(rad));
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "dishwasher": {
      [-d / 4, 0, d / 4].forEach((ly) => {
        const p1 = L(-(w / 2 - 8), ly), p2 = L(w / 2 - 8, ly);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "water": {
      const r = Math.min(w, d) * 0.28;
      const c = L(0, 0);
      shapes.push({ type: "circle", cx: c.x, cy: c.y, r });
      const p1 = L(-w / 2, 0), p2 = L(w / 2, 0), p3 = L(0, -d / 2), p4 = L(0, d / 2);
      shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      shapes.push({ type: "line", x1: p3.x, y1: p3.y, x2: p4.x, y2: p4.y });
      break;
    }
    case "door": {
      const hinge = L(-w / 2, 0), tip = L(-w / 2, w * 0.9), other = L(w / 2, 0);
      shapes.push({ type: "line", x1: hinge.x, y1: hinge.y, x2: tip.x, y2: tip.y });
      shapes.push({ type: "arc", x1: tip.x, y1: tip.y, x2: other.x, y2: other.y, r: w, rot: angleDeg });
      break;
    }
    case "doubledoor": {
      const half = w / 4;
      const hingeL = L(-w / 2, 0), tipL = L(-w / 2, half * 0.9), midL = L(0, 0);
      shapes.push({ type: "line", x1: hingeL.x, y1: hingeL.y, x2: tipL.x, y2: tipL.y });
      shapes.push({ type: "arc", x1: tipL.x, y1: tipL.y, x2: midL.x, y2: midL.y, r: half, rot: angleDeg });
      const hingeR = L(w / 2, 0), tipR = L(w / 2, half * 0.9), midR = L(0, 0);
      shapes.push({ type: "line", x1: hingeR.x, y1: hingeR.y, x2: tipR.x, y2: tipR.y });
      shapes.push({ type: "arc", x1: midR.x, y1: midR.y, x2: tipR.x, y2: tipR.y, r: half, rot: angleDeg });
      break;
    }
    case "doorframe": {
      // montants seuls : deux traits en travers de l'épaisseur, pas de débattement
      [-w / 2 + 2, w / 2 - 2].forEach((lx) => {
        const p1 = L(lx, -d / 2), p2 = L(lx, d / 2);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "window": {
      [-1.5, 1.5].forEach((ly) => {
        const p1 = L(-w / 2, ly), p2 = L(w / 2, ly);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "glasswall": {
      [-1.2, 1.2].forEach((ly) => {
        const p1 = L(-w / 2, ly), p2 = L(w / 2, ly);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "bay": {
      [-1.5, 1.5].forEach((ly) => {
        const p1 = L(-w / 2, ly), p2 = L(w / 2, ly);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      const mid = L(0, 0), armTip = L(w * 0.18, 0), arrowA = L(w * 0.1, -6), arrowB = L(w * 0.1, 6);
      shapes.push({ type: "line", x1: mid.x, y1: mid.y, x2: armTip.x, y2: armTip.y });
      shapes.push({ type: "line", x1: armTip.x, y1: armTip.y, x2: arrowA.x, y2: arrowA.y });
      shapes.push({ type: "line", x1: armTip.x, y1: armTip.y, x2: arrowB.x, y2: arrowB.y });
      break;
    }
    case "bathtub": {
      const bw = w - 10, bd = d - 10;
      shapes.push({ type: "polygon", points: [L(-bw / 2, -bd / 2), L(bw / 2, -bd / 2), L(bw / 2, bd / 2), L(-bw / 2, bd / 2)] });
      const drain = L(w / 2 - 14, 0);
      shapes.push({ type: "circle", cx: drain.x, cy: drain.y, r: 4 });
      break;
    }
    case "showertray": {
      const p1 = L(-w / 2 + 6, -d / 2 + 6), p2 = L(w / 2 - 6, d / 2 - 6);
      const p3 = L(w / 2 - 6, -d / 2 + 6), p4 = L(-w / 2 + 6, d / 2 - 6);
      shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      shapes.push({ type: "line", x1: p3.x, y1: p3.y, x2: p4.x, y2: p4.y });
      const c = L(0, 0);
      shapes.push({ type: "circle", cx: c.x, cy: c.y, r: 4 });
      break;
    }
    case "toilet": {
      const tank = [L(-w / 2 + 4, -d / 2), L(w / 2 - 4, -d / 2), L(w / 2 - 4, -d / 2 + 8), L(-w / 2 + 4, -d / 2 + 8)];
      shapes.push({ type: "polygon", points: tank });
      const bowl = L(0, d * 0.15);
      shapes.push({ type: "circle", cx: bowl.x, cy: bowl.y, r: Math.min(w, d) * 0.32 });
      break;
    }
    case "sofa": {
      const back1 = L(-w / 2, -d / 2), back2 = L(w / 2, -d / 2);
      shapes.push({ type: "line", x1: back1.x, y1: back1.y, x2: back2.x, y2: back2.y });
      [-w / 6, w / 6].forEach((lx) => {
        const p1 = L(lx, -d / 2 + 6), p2 = L(lx, d / 2 - 4);
        shapes.push({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      });
      break;
    }
    case "radiator": {
      const a = L(-w / 2 + 2, 0), b = L(w / 2 - 2, 0);
      shapes.push({ type: "line", x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      break;
    }
    case "bed": {
      const pillowW = w * 0.35, pillowH = Math.min(24, d * 0.25);
      const left = [L(-w / 2 + 6, -d / 2 + 6), L(-w / 2 + 6 + pillowW, -d / 2 + 6), L(-w / 2 + 6 + pillowW, -d / 2 + 6 + pillowH), L(-w / 2 + 6, -d / 2 + 6 + pillowH)];
      const right = [L(w / 2 - 6 - pillowW, -d / 2 + 6), L(w / 2 - 6, -d / 2 + 6), L(w / 2 - 6, -d / 2 + 6 + pillowH), L(w / 2 - 6 - pillowW, -d / 2 + 6 + pillowH)];
      shapes.push({ type: "polygon", points: left });
      shapes.push({ type: "polygon", points: right });
      const fold1 = L(-w / 2, -d / 2 + pillowH + 16), fold2 = L(w / 2, -d / 2 + pillowH + 16);
      shapes.push({ type: "line", x1: fold1.x, y1: fold1.y, x2: fold2.x, y2: fold2.y });
      break;
    }
    default: break;
  }
  return shapes;
}

function SymbolShapes({ item }) {
  return getSymbolShapes(item).map((s, i) => {
    if (s.type === "polygon") return <polygon key={i} points={s.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#1d2733" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />;
    if (s.type === "circle") return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill="none" stroke="#1d2733" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />;
    if (s.type === "line") return <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke="#1d2733" strokeWidth={0.8} vectorEffect="non-scaling-stroke" />;
    if (s.type === "arc") return <path key={i} d={`M ${s.x1} ${s.y1} A ${s.r} ${s.r} ${s.rot} 0 1 ${s.x2} ${s.y2}`} fill="none" stroke="#1d2733" strokeWidth={0.6} strokeDasharray="2,2" vectorEffect="non-scaling-stroke" />;
    return null;
  });
}

function buildShapeElement(s) {
  if (s.type === "polygon") return `<polygon points="${s.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" fill="none" stroke="#111" stroke-width="1"/>`;
  if (s.type === "circle") return `<circle cx="${s.cx.toFixed(1)}" cy="${s.cy.toFixed(1)}" r="${s.r.toFixed(1)}" fill="none" stroke="#111" stroke-width="1"/>`;
  if (s.type === "line") return `<line x1="${s.x1.toFixed(1)}" y1="${s.y1.toFixed(1)}" x2="${s.x2.toFixed(1)}" y2="${s.y2.toFixed(1)}" stroke="#111" stroke-width="1"/>`;
  if (s.type === "arc") return `<path d="M ${s.x1.toFixed(1)} ${s.y1.toFixed(1)} A ${s.r.toFixed(1)} ${s.r.toFixed(1)} ${s.rot.toFixed(1)} 0 1 ${s.x2.toFixed(1)} ${s.y2.toFixed(1)}" fill="none" stroke="#111" stroke-width="0.8" stroke-dasharray="2,2"/>`;
  return "";
}

function buildCylArrays(w, h, d, N = 48) {
  const rx = w / 2, rz = d / 2, pos = [], nor = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    let nx = c / rx, nz = sn / rz; const l = Math.hypot(nx, nz); nx /= l; nz /= l;
    pos.push(c * rx, 0, sn * rz, c * rx, h, sn * rz); nor.push(nx, 0, nz, nx, 0, nz);
  }
  for (let i = 0; i < N; i++) { const b0 = 2 * i, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3; idx.push(b0, t1, b1, b0, t0, t1); }
  [[h, 1], [0, -1]].forEach(([y, ny]) => {
    const c = pos.length / 3; pos.push(0, y, 0); nor.push(0, ny, 0);
    const r0 = pos.length / 3;
    for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; pos.push(Math.cos(a) * rx, y, Math.sin(a) * rz); nor.push(0, ny, 0); }
    for (let i = 0; i < N; i++) { const p = r0 + i, q = r0 + ((i + 1) % N); idx.push(...(ny > 0 ? [c, q, p] : [c, p, q])); }
  });
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint16Array(idx) };
}
function buildBoxArrays(w, h, d) {
  const x = w / 2, y = h, z = d / 2;
  const positions = new Float32Array([
    x, 0, -z, x, 0, z, x, y, z, x, y, -z,
    -x, 0, z, -x, 0, -z, -x, y, -z, -x, y, z,
    -x, y, -z, x, y, -z, x, y, z, -x, y, z,
    -x, 0, z, x, 0, z, x, 0, -z, -x, 0, -z,
    -x, 0, z, x, 0, z, x, y, z, -x, y, z,
    x, 0, -z, -x, 0, -z, -x, y, -z, x, y, -z,
  ]);
  const normals = new Float32Array([
    1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
    -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
    0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15, 16, 17, 18, 16, 18, 19, 20, 21, 22, 20, 22, 23,
  ]);
  return { positions, normals, indices };
}
// --- Évier et plaque de cuisson : ils traversent toujours le plan de travail qui les porte ---
// Le plan est découpé (trou de l'empreinte), l'évier s'enfonce dans une cuve, la plaque est encastrée.
// Tout est calculé dans le repère local de l'objet : x = largeur (u), z = profondeur (v).
const isMounted = (e) => !!e.mounted || e.id === "shelf" || e.id === "coat-rack" || e.id === "radiator" || e.id === "towel-radiator" || e.id === "pendant" || e.id === "mirror"; // objets muraux à hauteur de fixation réglable
const isWorktop = (e) => e.id === "worktop" || e.id.startsWith("mb-pdt");
const isCutout = (e) => e.id === "sink" || e.id === "stove";
const SINK_DEPTH = 18;
function toLocal(obj, p) {
  const dx = p.x - obj.centerX, dy = p.y - obj.centerY;
  return { x: dx * obj.u.x + dy * obj.u.y, z: dx * obj.v.x + dy * obj.v.y };
}
function aabbLocal(obj, pts) {
  const cs = pts.map((p) => toLocal(obj, p));
  return { x0: Math.min(...cs.map((c) => c.x)), x1: Math.max(...cs.map((c) => c.x)), z0: Math.min(...cs.map((c) => c.z)), z1: Math.max(...cs.map((c) => c.z)) };
}
// Retire le rectangle h du rectangle r ; renvoie r lui-même s'ils ne se touchent pas.
function subtractRect(r, h) {
  const ix0 = Math.max(r.x0, h.x0), ix1 = Math.min(r.x1, h.x1), iz0 = Math.max(r.z0, h.z0), iz1 = Math.min(r.z1, h.z1);
  if (ix0 >= ix1 || iz0 >= iz1) return [r];
  const out = [];
  if (r.x0 < ix0) out.push({ x0: r.x0, x1: ix0, z0: r.z0, z1: r.z1 });
  if (ix1 < r.x1) out.push({ x0: ix1, x1: r.x1, z0: r.z0, z1: r.z1 });
  if (r.z0 < iz0) out.push({ x0: ix0, x1: ix1, z0: r.z0, z1: iz0 });
  if (iz1 < r.z1) out.push({ x0: ix0, x1: ix1, z0: iz1, z1: r.z1 });
  return out;
}
// Plan de travail qui porte l'évier / la plaque : celui dont l'emprise contient le centre de l'objet.
function hostWorktop(f, all) {
  let best = null;
  all.forEach((o) => {
    if (!isWorktop(o.catalogEntry)) return;
    const c = toLocal(o, { x: f.centerX, y: f.centerY });
    if (Math.abs(c.x) > o.width / 2 || Math.abs(c.z) > o.depth / 2) return;
    const top = o.catalogEntry.yOffset + o.catalogEntry.height;
    if (!best || top > best.top) best = { item: o, top, thick: o.catalogEntry.height };
  });
  return best;
}
function worktopBoxes(item, all) {
  const e = item.catalogEntry;
  let rects = [{ x0: -item.width / 2, x1: item.width / 2, z0: -item.depth / 2, z1: item.depth / 2 }];
  all.forEach((f) => {
    if (!isCutout(f.catalogEntry)) return;
    const host = hostWorktop(f, all);
    if (!host || host.item.uid !== item.uid) return;
    const hole = aabbLocal(item, f.corners);
    rects = rects.flatMap((r) => subtractRect(r, hole));
  });
  const boxes = rects.map((r) => mbBox((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2, r.x1 - r.x0, e.height, r.z1 - r.z0, e.color));
  if (e.withLegs && e.yOffset > 1) {
    const inset = Math.min(6, item.width / 4, item.depth / 4), lw = 5;
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => boxes.push(
      mbBox(sx * (item.width / 2 - inset), -e.yOffset, sz * (item.depth / 2 - inset), lw, e.yOffset, lw, e.color))));
  }
  return boxes;
}
function cutoutBoxes(item, all) {
  const e = item.catalogEntry, w = item.width, d = item.depth;
  const host = hostWorktop(item, all);
  const top = (host ? host.top : e.yOffset + e.height) - e.yOffset; // surface du plan, dans le repère de l'objet
  const thick = host ? host.thick : 4;
  if (e.id === "sink") {
    const steel = "#c9d1d9", inner = "#9aa6b2", tapC = "#aeb7c0";
    const rim = Math.min(2.5, w / 4, d / 4), t = 0.8, bw = w - 2 * rim, bd = d - 2 * rim, yB = top - SINK_DEPTH;
    return [
      // cadre : traverse le plan de travail sur toute son épaisseur et dépasse de 0,6 cm
      mbBox(0, top - thick, -(d - rim) / 2, w, thick + 0.6, rim, steel),
      mbBox(0, top - thick, (d - rim) / 2, w, thick + 0.6, rim, steel),
      mbBox(-(w - rim) / 2, top - thick, 0, rim, thick + 0.6, bd, steel),
      mbBox((w - rim) / 2, top - thick, 0, rim, thick + 0.6, bd, steel),
      // cuve : fond et quatre parois
      mbBox(0, yB, 0, bw, t, bd, inner),
      mbBox(0, yB, -(bd - t) / 2, bw, SINK_DEPTH, t, inner),
      mbBox(0, yB, (bd - t) / 2, bw, SINK_DEPTH, t, inner),
      mbBox(-(bw - t) / 2, yB, 0, t, SINK_DEPTH, bd - 2 * t, inner),
      mbBox((bw - t) / 2, yB, 0, t, SINK_DEPTH, bd - 2 * t, inner),
      // robinet : colonne + bec
      mbBox(0, top + 0.6, -d / 2 + rim / 2, 3, 20, 3, tapC),
      mbBox(0, top + 0.6 + 18, -d / 2 + rim / 2 + 6, 2, 2, 12, tapC),
    ];
  }
  const zs = Math.min(w, d) * 0.3;
  return [
    mbBox(0, top - 6, 0, w - 2, 6, d - 2, "#3a3f48"), // corps encastré, il traverse le plan
    mbBox(0, top, 0, w, 0.6, d, "#15181d"), // vitre
    ...[[-w / 4, -d / 4], [w / 4, -d / 4], [-w / 4, d / 4], [w / 4, d / 4]].map(([x, z]) => mbBox(x, top + 0.6, z, zs, 0.1, zs, "#4a505a")),
  ];
}
// Creuse la cuve de l'évier dans les caissons situés dessous (sinon elle resterait cachée dans le meuble).
function carveSinkCavities(item, boxes, all) {
  const e = item.catalogEntry;
  let out = boxes;
  all.forEach((f) => {
    if (f.catalogEntry.id !== "sink" || f.uid === item.uid) return;
    const host = hostWorktop(f, all);
    if (!host) return;
    const rim = Math.min(2.5, f.width / 4, f.depth / 4);
    const a = aabbLocal(item, f.corners);
    const cav = { x0: a.x0 + rim, x1: a.x1 - rim, z0: a.z0 + rim, z1: a.z1 - rim };
    if (cav.x0 >= cav.x1 || cav.z0 >= cav.z1) return;
    const yFloor = host.top - SINK_DEPTH;
    out = out.flatMap((b) => {
      if (b.w <= 5 || b.h <= 5 || b.d <= 5) return [b]; // façades, poignées, socle : on n'y touche pas
      const bot = e.yOffset + b.y, top = bot + b.h;
      if (bot >= host.top - 0.1) return [b]; // au-dessus du plan (meubles hauts) : rien à creuser
      const r = { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 };
      const pieces = subtractRect(r, cav);
      if (pieces.length === 1 && pieces[0] === r) return [b];
      const res = [];
      if (bot < yFloor) res.push({ ...b, h: Math.min(top, yFloor) - bot });
      const upBot = Math.max(bot, yFloor);
      if (top > upBot) pieces.forEach((p) => res.push(mbBox((p.x0 + p.x1) / 2, upBot - e.yOffset, (p.z0 + p.z1) / 2, p.x1 - p.x0, top - upBot, p.z1 - p.z0, b.color)));
      return res;
    });
  });
  return out;
}
// --- Murs 3D : pleins et colorés, visibles seulement de l'intérieur de la pièce (face arrière non
// dessinée) et percés là où une porte, une fenêtre ou une baie est posée sur le mur. ---
const isWallOpening = (e) => e.band === "opening" && e.id !== "shower-screen" && e.id !== "glass-partition";
function pointInPoly(p, verts) {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const a = verts[i], b = verts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
// Géométrie d'un mur : repère le long du mur (dir), normale intérieure (n) et sens d'enroulement.
function wallInfo(room, i) {
  const verts = room.vertices, A = verts[i], B = verts[(i + 1) % verts.length];
  const L = Math.hypot(B.x - A.x, B.y - A.y);
  if (L < 1) return null;
  const dir = { x: (B.x - A.x) / L, y: (B.y - A.y) / L };
  let n = { x: -dir.y, y: dir.x }, flipped = false;
  if (!pointInPoly({ x: (A.x + B.x) / 2 + n.x * 3, y: (A.y + B.y) / 2 + n.y * 3 }, verts)) { n = { x: -n.x, y: -n.y }; flipped = true; }
  return { A, B, L, dir, n, flipped };
}
// Rectangles pleins d'un mur (x = abscisse le long du mur, z = hauteur) une fois les ouvertures retirées.
function wallRects(room, openings, w) {
  let rects = [{ x0: 0, x1: w.L, z0: 0, z1: room.height }];
  openings.forEach((o) => {
    const rel = { x: o.centerX - w.A.x, y: o.centerY - w.A.y };
    const along = rel.x * w.dir.x + rel.y * w.dir.y, perp = Math.abs(rel.x * w.n.x + rel.y * w.n.y);
    if (perp > 20 || Math.abs(o.u.x * w.dir.x + o.u.y * w.dir.y) < 0.9 || along < 0 || along > w.L) return;
    const e = o.catalogEntry;
    const hole = { x0: Math.max(0, along - o.width / 2), x1: Math.min(w.L, along + o.width / 2), z0: Math.max(0, e.yOffset), z1: Math.min(room.height, e.yOffset + e.height) };
    rects = rects.flatMap((r) => subtractRect(r, hole));
  });
  return rects;
}
// Murs 3D. `zones` : carrelage par mur ({ [i]: { cfg, mat } }) ; la partie sous la hauteur de pose est carrelée.
function buildWallMeshes(room, openings, wallColor, zones = {}, edges = true) {
  const meshes = [];
  const mat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.95, metalness: 0 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x3a4654 });
  room.vertices.forEach((_, i) => {
    const w = wallInfo(room, i);
    if (!w) return;
    const rects = wallRects(room, openings, w);
    const zone = zones[i];
    const lim = zone ? Math.max(1, Math.min(room.height, zone.cfg.height ?? room.height)) : 0;
    const plain = [], tiled = [];
    rects.forEach((r) => {
      if (!zone) { plain.push(r); return; }
      if (r.z0 < lim) tiled.push({ ...r, z1: Math.min(r.z1, lim) });
      if (r.z1 > lim) plain.push({ ...r, z0: Math.max(r.z0, lim) });
    });
    [[plain, mat], [tiled, zone && zone.mat]].forEach(([list, material]) => {
      if (!list.length || !material) return;
      const pos = [], nor = [], uv = [];
      const Pt = (u, v) => [(w.A.x + w.dir.x * u) / 100, v / 100, (w.A.y + w.dir.y * u) / 100];
      list.forEach((r) => {
        const c = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
        (w.flipped ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).forEach((k) => {
          pos.push(...Pt(c[k][0], c[k][1])); nor.push(w.n.x, 0, w.n.y); uv.push(c[k][0] / 100, c[k][1] / 100);
        });
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      mesh.userData.zone = "w" + i;
      if (edges) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
      meshes.push(mesh);
    });
  });
  return meshes;
}

// ---------------------------------------------------------------------------
// Carrelage : catalogue de carreaux, calepinage (textures périodiques), quantités
// ---------------------------------------------------------------------------
const TILE_PATTERNS = [
  { id: "grid", label: "Droite (joints alignés)" },
  { id: "bond2", label: "Décalée 1/2 (à l'anglaise)" },
  { id: "bond3", label: "Décalée 1/3" },
  { id: "bond4", label: "Décalée 1/4" },
  { id: "checker", label: "Damier (2 carreaux)" },
  { id: "herring", label: "Bâtons rompus (baguettes rectangulaires)" },
];
const TILE_SAMPLES = [
  { name: "Grès cérame 60×60 gris", w: 60, h: 60, joint: 3, color: "#8f8f8c", finish: "mat" },
  { name: "Grand format 120×60 beige", w: 120, h: 60, joint: 2, color: "#cbbfa9", finish: "mat" },
  { name: "Métro 7,5×15 blanc", w: 15, h: 7.5, joint: 2, color: "#f1f0ec", finish: "brillant" },
  { name: "Zellige 10×10 vert", w: 10, h: 10, joint: 3, color: "#4f7a64", finish: "brillant" },
  { name: "Carreau ciment 20×20 noir", w: 20, h: 20, joint: 2, color: "#2f3135", finish: "mat" },
  { name: "Carreau ciment 20×20 crème", w: 20, h: 20, joint: 2, color: "#e6dcc8", finish: "mat" },
];
function normalizeTiles(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && typeof t === "object" && t.id && Number(t.w) > 0 && Number(t.h) > 0).map((t) => ({
    id: String(t.id), name: String(t.name || "Carreau"), w: Number(t.w), h: Number(t.h),
    joint: Number.isFinite(Number(t.joint)) ? Math.max(0, Number(t.joint)) : 3,
    color: typeof t.color === "string" ? t.color : "#b9b6b0", finish: t.finish === "brillant" ? "brillant" : "mat",
    image: typeof t.image === "string" && t.image.startsWith("data:image/") ? t.image : null,
  }));
}
function defaultZoneCfg(tileId, height) {
  return { tileId, tile2Id: null, pattern: "grid", rotation: 0, offX: 0, offY: 0, jointColor: "#b9b6b0", variation: 3, rand90: false, height };
}
const zoneCfgOf = (room, key) => (key === "floor" ? room.tiling?.floor : room.tiling?.walls?.[key.slice(1)]) || null;
// Image d'un carreau (cache par contenu).
const tileImageCache = new Map();
function loadTileImage(tile) {
  if (!tile || !tile.image) return Promise.resolve(null);
  const key = tile.id + ":" + tile.image.length;
  if (!tileImageCache.has(key)) tileImageCache.set(key, new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = tile.image; }));
  return tileImageCache.get(key);
}
function seededRng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Cellule périodique du calepinage (plusieurs carreaux, joints compris) → textures couleur, relief et rugosité.
const tileCellCache = new Map();
async function buildTileCell(tile, tile2, cfg) {
  const key = JSON.stringify([tile, tile2 && cfg.pattern === "checker" ? tile2 : null, cfg.pattern, cfg.jointColor, cfg.variation, cfg.rand90]);
  if (tileCellCache.has(key)) return tileCellCache.get(key);
  const pat = cfg.pattern || "grid", n = pat === "bond2" ? 2 : pat === "bond3" ? 3 : pat === "bond4" ? 4 : 1;
  const j = Math.max(0, tile.joint) / 10, tw = tile.w + j, th = tile.h + j;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let C = clamp(Math.round(100 / tw), 2, 30), R = clamp(Math.round(100 / th), 2, 30);
  R = Math.ceil(R / n) * n;
  if (pat === "checker") { if (C % 2) C++; if (R % 2) R++; }
  const W = C * tw, H = R * th, ppc = Math.min(16, 4096 / Math.max(W, H));
  const pxW = Math.max(2, Math.round(W * ppc)), pxH = Math.max(2, Math.round(H * ppc)), sx = pxW / W, sy = pxH / H;
  const mk = () => { const c = document.createElement("canvas"); c.width = pxW; c.height = pxH; return [c, c.getContext("2d")]; };
  const [cMap, ctx] = mk(), [cBump, bctx] = mk(), [cRough, rctx] = mk();
  const [im1, im2] = await Promise.all([loadTileImage(tile), pat === "checker" && tile2 ? loadTileImage(tile2) : null]);
  ctx.fillStyle = cfg.jointColor || "#b9b6b0"; ctx.fillRect(0, 0, pxW, pxH);
  bctx.fillStyle = "#000"; bctx.fillRect(0, 0, pxW, pxH);
  rctx.fillStyle = "#f2f2f2"; rctx.fillRect(0, 0, pxW, pxH);
  const rnd = seededRng(tile.id.split("").reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  const variation = (cfg.variation || 0) / 100, canRot = !!cfg.rand90 && Math.abs(tile.w - tile.h) < 0.01;
  const vr = [], rr = [];
  for (let r = 0; r < R; r++) { vr.push([]); rr.push([]); for (let c = 0; c < C; c++) { vr[r].push((rnd() - 0.5) * 2 * variation); rr[r].push(canRot ? Math.floor(rnd() * 4) : 0); } }
  const roughV = tile.finish === "brillant" ? "#3a3a3a" : "#bfbfbf";
  for (let r = 0; r < R; r++) {
    const shift = n > 1 ? ((r % n) / n) * tw : 0;
    for (let c = -1; c <= C; c++) {
      const cw = ((c % C) + C) % C, t = pat === "checker" && (cw + r) % 2 === 1 && tile2 ? tile2 : tile, im = t === tile2 && tile2 ? im2 : im1;
      const x = (c * tw + shift + j / 2) * sx, y = (r * th + j / 2) * sy, w = tile.w * sx, h = tile.h * sy;
      [[ctx, 0], [bctx, 1], [rctx, 2]].forEach(([g, kind]) => {
        if (kind === 1) { g.fillStyle = "#fff"; g.fillRect(x, y, w, h); return; }
        if (kind === 2) { g.fillStyle = roughV; g.fillRect(x, y, w, h); return; }
        g.save();
        g.beginPath(); g.rect(x, y, w, h); g.clip();
        if (im) { g.translate(x + w / 2, y + h / 2); g.rotate((rr[r][cw] * Math.PI) / 2); g.drawImage(im, -w / 2, -h / 2, w, h); }
        else { g.fillStyle = t.color; g.fillRect(x, y, w, h); }
        const v = vr[r][cw];
        if (v !== 0) { g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x, y, w, h); }
        g.restore();
      });
    }
  }
  const mkTex = (cv, srgb) => { const tx = new THREE.CanvasTexture(cv); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = MAX_ANISO; if (srgb) tx.colorSpace = THREE.SRGBColorSpace; return tx; };
  const cell = { map: mkTex(cMap, true), bump: mkTex(cBump, false), rough: mkTex(cRough, false), W, H };
  tileCellCache.set(key, cell);
  return cell;
}
// Libère la mémoire (GPU et canvas) des textures du cache qui ne servent plus : seules restent celles affichées
// et celles de l'affichage précédent (encore attachées aux maillages jusqu'à leur reconstruction).
const preparedTiles = new WeakMap(); // cellule → (placement → textures prêtes pour la 3D)
function pruneTileCache(keep) {
  for (const [k, cell] of tileCellCache) {
    if (keep.has(cell)) continue;
    (preparedTiles.get(cell) || new Map()).forEach((pr) => [pr.map, pr.bump, pr.rough].forEach((x) => x.dispose()));
    preparedTiles.delete(cell);
    [cell.map, cell.bump, cell.rough].forEach((x) => { x.dispose(); if (x.image) { x.image.width = 0; x.image.height = 0; } });
    tileCellCache.delete(k);
  }
}
// Libère géométries, matériaux et toutes leurs textures d'objets 3D retirés de la scène.
function disposeObjects(objs) {
  objs.forEach((o) => o.traverse((c) => { c.geometry?.dispose(); if (c.material) { if (!c.material.userData.sharedMaps) ["map", "bumpMap", "roughnessMap"].forEach((k) => c.material[k]?.dispose()); c.material.dispose(); } }));
}
// --- Carreau par carreau : textures non périodiques (exceptions) et repérage d'un carreau cliqué ---
function hash2(a, b, sd) { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(sd | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const tileRotOf = (cfg, c, r, canRot) => (((canRot ? Math.floor(hash2(c, r, 2) * 4) : 0) + ((cfg.rots && cfg.rots[c + "," + r]) || 0)) % 4 + 4) % 4;
const sameTileDims = (t, base, k) => Math.abs((k % 2 ? t.h : t.w) - base.w) < 0.01 && Math.abs((k % 2 ? t.w : t.h) - base.h) < 0.01 && Math.abs(t.joint - base.joint) < 0.01;
const hasExceptions = (cfg) => !!cfg && ((cfg.overrides && Object.keys(cfg.overrides).length > 0) || (cfg.rots && Object.keys(cfg.rots).length > 0));
function zoneFrame(cfg, isFloor) { const th = ((cfg.rotation || 0) * Math.PI) / 180; return { c: Math.cos(th), s: Math.sin(th), ox: cfg.offX || 0, oy: (isFloor ? -1 : 1) * (cfg.offY || 0) }; }
const toPattern = (f, u, v) => { const dx = u - f.ox, dy = v - f.oy; return [f.c * dx + f.s * dy, -f.s * dx + f.c * dy]; };
const patternRows = (cfg) => (cfg.pattern === "bond2" ? 2 : cfg.pattern === "bond3" ? 3 : cfg.pattern === "bond4" ? 4 : 1);
// Bâtons rompus : paires (m, p) d'un baguette couchée H et d'une baguette debout V, emplacements a×b (joint compris).
// H(m,p) en (m·a + p·b, m·a − p·b), V juste à droite, descendu de b − a : pavage sans trou pour toutes proportions.
// Clé de case : c = 2m (H) ou 2m+1 (V), r = p.
const herringDims = (tile) => { const j = tile.joint / 10, L = Math.max(tile.w, tile.h), W = Math.min(tile.w, tile.h); return { j, L, W, a: W + j, b: L + j }; };
function herringSlots(a, b, m, p) {
  const ox = m * a + p * b, oy = m * a - p * b;
  return [{ c: 2 * m, r: p, sx: ox, sy: oy, sw: b, sh: a, vert: false }, { c: 2 * m + 1, r: p, sx: ox + b, sy: oy - (b - a), sw: a, sh: b, vert: true }];
}
// Carreaux d'une surface dans le repère du calepinage (y vers le haut) : case (c, r), rectangle du carreau (x, y, w, h),
// emplacement joint compris (sx, sy, sw, sh) et orientation de base k0 (quarts de tour) de l'image du carreau.
function patternTiles(cfg, tile, qx0, qx1, qy0, qy1) {
  const out = [];
  if (cfg.pattern === "herring") {
    const { j, a, b } = herringDims(tile), lying = tile.w >= tile.h;
    const ms = [], ps = []; [[qx0, qy0], [qx0, qy1], [qx1, qy0], [qx1, qy1]].forEach(([X, Y]) => { ms.push((X + Y) / (2 * a)); ps.push((X - Y) / (2 * b)); });
    for (let m = Math.floor(Math.min(...ms)) - 2; m <= Math.ceil(Math.max(...ms)) + 2; m++) {
      for (let p = Math.floor(Math.min(...ps)) - 2; p <= Math.ceil(Math.max(...ps)) + 2; p++) {
        herringSlots(a, b, m, p).forEach((s) => {
          if (s.sx > qx1 || s.sx + s.sw < qx0 || s.sy > qy1 || s.sy + s.sh < qy0) return;
          out.push({ ...s, x: s.sx + j / 2, y: s.sy + j / 2, w: s.sw - j, h: s.sh - j, k0: s.vert === lying ? 1 : 0 });
        });
      }
    }
    return out;
  }
  const n = patternRows(cfg), j = tile.joint / 10, tw = tile.w + j, th = tile.h + j;
  for (let r = Math.floor(qy0 / th); r <= Math.ceil(qy1 / th); r++) {
    const shift = n > 1 ? ((((r % n) + n) % n) / n) * tw : 0;
    for (let c = Math.floor((qx0 - shift) / tw); c <= Math.ceil((qx1 - shift) / tw); c++) {
      out.push({ c, r, sx: c * tw + shift, sy: r * th, sw: tw, sh: th, x: c * tw + shift + j / 2, y: r * th + j / 2, w: tile.w, h: tile.h, k0: 0 });
    }
  }
  return out;
}
// Orientation finale d'un carreau : rotations demandées (pinceau, lot, aléatoire) ; en bâtons rompus, seuls les demi-tours gardent la baguette dans son emplacement.
const tileTurns = (cfg, q, kr) => (cfg.pattern === "herring" ? (q.k0 + (kr & 2)) % 4 : kr);
const fitsSlot = (t, base, q, K) => Math.abs((K % 2 ? t.h : t.w) - q.w) < 0.01 && Math.abs((K % 2 ? t.w : t.h) - q.h) < 0.01 && Math.abs(t.joint - base.joint) < 0.01;
function patternSlot(cfg, tile, q) {
  if (cfg.pattern === "herring") {
    const { a, b } = herringDims(tile), m0 = Math.floor((q[0] + q[1]) / (2 * a)), p0 = Math.floor((q[0] - q[1]) / (2 * b));
    for (let m = m0 - 2; m <= m0 + 2; m++) for (let p = p0 - 2; p <= p0 + 2; p++) {
      const s = herringSlots(a, b, m, p).find((z) => q[0] >= z.sx && q[0] < z.sx + z.sw && q[1] >= z.sy && q[1] < z.sy + z.sh);
      if (s) return [s.c, s.r];
    }
    return [2 * m0, p0];
  }
  const n = patternRows(cfg), j = tile.joint / 10, tw = tile.w + j, th = tile.h + j, r = Math.floor(q[1] / th);
  return [Math.floor((q[0] - (((r % n) + n) % n / n) * tw) / tw), r];
}
async function buildZoneTexture(cfg, byId, pts, isFloor, baseColor) {
  const tile = byId[cfg.tileId];
  if (!tile) return null;
  const tile2 = cfg.pattern === "checker" && cfg.tile2Id ? byId[cfg.tile2Id] : null, ov = cfg.overrides || {};
  const used = new Set([tile.id]); if (tile2) used.add(tile2.id);
  Object.values(ov).forEach((v) => { if (byId[v]) used.add(v); });
  const key = JSON.stringify(["zone", cfg, pts, isFloor, baseColor, [...used].map((id) => byId[id])]);
  if (tileCellCache.has(key)) return tileCellCache.get(key);
  const imgs = {}; await Promise.all([...used].map(async (id) => { imgs[id] = await loadTileImage(byId[id]); }));
  const f = zoneFrame(cfg, isFloor), qs = pts.map((pt) => toPattern(f, pt[0], pt[1]));
  const j = tile.joint / 10, tw = tile.w + j, th = tile.h + j;
  const qx0 = Math.min(...qs.map((q) => q[0])) - tw, qx1 = Math.max(...qs.map((q) => q[0])) + tw;
  const qy0 = Math.min(...qs.map((q) => q[1])) - th, qy1 = Math.max(...qs.map((q) => q[1])) + th;
  const W = qx1 - qx0, H = qy1 - qy0, ppc = Math.min(16, 4096 / Math.max(W, H)), sx = ppc;
  const pxW = Math.max(2, Math.round(W * ppc)), pxH = Math.max(2, Math.round(H * ppc)), k = 0.5;
  const mk = (kk) => { const c = document.createElement("canvas"); c.width = Math.max(2, Math.round(pxW * kk)); c.height = Math.max(2, Math.round(pxH * kk)); const g = c.getContext("2d"); g.setTransform(kk, 0, 0, kk, 0, 0); return [c, g]; };
  const [cMap, ctx] = mk(1), [cBump, bctx] = mk(k), [cRough, rctx] = mk(k);
  ctx.fillStyle = cfg.jointColor || "#b9b6b0"; ctx.fillRect(0, 0, pxW, pxH);
  bctx.fillStyle = "#000"; bctx.fillRect(0, 0, pxW, pxH);
  rctx.fillStyle = "#f2f2f2"; rctx.fillRect(0, 0, pxW, pxH);
  const variation = (cfg.variation || 0) / 100, canRot = !!cfg.rand90 && Math.abs(tile.w - tile.h) < 0.01;
  {
    for (const q of patternTiles(cfg, tile, qx0, qx1, qy0, qy1)) {
      const { c, r } = q, o = ov[c + "," + r], none = o === "none";
      const t = none ? null : byId[o] || (tile2 && (((c + r) % 2) + 2) % 2 === 1 ? tile2 : tile);
      if (none) { ctx.fillStyle = baseColor; ctx.fillRect((q.sx - qx0) * sx, (qy1 - (q.sy + q.sh)) * sx, q.sw * sx, q.sh * sx); continue; }
      const x = (q.x - qx0) * sx, y = (qy1 - (q.y + q.h)) * sx, w = q.w * sx, h = q.h * sx, im = imgs[t.id];
      const kr = tileTurns(cfg, q, tileRotOf(cfg, c, r, canRot)), sw_ = kr % 2 ? t.h : t.w, sh_ = kr % 2 ? t.w : t.h, rough = t.finish === "brillant" ? "#3a3a3a" : "#bfbfbf";
      if (fitsSlot(t, tile, q, kr)) {
        bctx.fillStyle = "#fff"; bctx.fillRect(x, y, w, h);
        rctx.fillStyle = rough; rctx.fillRect(x, y, w, h);
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        if (im) { ctx.translate(x + w / 2, y + h / 2); ctx.rotate(kr * Math.PI / 2); if (kr % 2) ctx.drawImage(im, -h / 2, -w / 2, h, w); else ctx.drawImage(im, -w / 2, -h / 2, w, h); }
        else { ctx.fillStyle = t.color; ctx.fillRect(x, y, w, h); }
        const v = (hash2(c, r, 1) - 0.5) * 2 * variation;
        if (v !== 0) { ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; ctx.fillRect(x, y, w, h); }
        ctx.restore();
      } else { // carreau d'une autre taille : la case est remplie de ses carreaux à leur vraie taille, coupés au bord
        const jt = t.joint / 10, ptw = sw_ + jt, pth = sh_ + jt;
        [ctx, bctx, rctx].forEach((g) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); });
        ctx.fillStyle = cfg.jointColor || "#b9b6b0"; ctx.fillRect(x, y, w, h);
        bctx.fillStyle = "#000"; bctx.fillRect(x, y, w, h);
        rctx.fillStyle = "#f2f2f2"; rctx.fillRect(x, y, w, h);
        for (let jj = 0; jj * pth < q.h; jj++) for (let ii = 0; ii * ptw < q.w; ii++) {
          const px = x + (ii * ptw + jt / 2) * sx, py = y + (jj * pth + jt / 2) * sx, pw = sw_ * sx, ph = sh_ * sx;
          bctx.fillStyle = "#fff"; bctx.fillRect(px, py, pw, ph);
          rctx.fillStyle = rough; rctx.fillRect(px, py, pw, ph);
          if (im) { ctx.save(); ctx.translate(px + pw / 2, py + ph / 2); ctx.rotate(kr * Math.PI / 2); if (kr % 2) ctx.drawImage(im, -ph / 2, -pw / 2, ph, pw); else ctx.drawImage(im, -pw / 2, -ph / 2, pw, ph); ctx.restore(); }
          else { ctx.fillStyle = t.color; ctx.fillRect(px, py, pw, ph); }
          const v = (hash2(c * 64 + ii, r * 64 + jj, 1) - 0.5) * 2 * variation;
          if (v !== 0) { ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; ctx.fillRect(px, py, pw, ph); }
        }
        [ctx, bctx, rctx].forEach((g) => g.restore());
      }
    }
  }
  const mkTex = (cv, srgb) => { const tx = new THREE.CanvasTexture(cv); tx.anisotropy = MAX_ANISO; if (srgb) tx.colorSpace = THREE.SRGBColorSpace; return tx; };
  const cell = { map: mkTex(cMap, true), bump: mkTex(cBump, false), rough: mkTex(cRough, false), W, H, qx0, qy0 };
  tileCellCache.set(key, cell);
  return cell;
}
function TileSubgrid({ q, tile, jointColor, sw }) {
  const t = q.t, sw_ = q.k % 2 ? t.h : t.w, sh_ = q.k % 2 ? t.w : t.h, jt = t.joint / 10, ptw = sw_ + jt, pth = sh_ + jt, subs = [];
  for (let jj = 0; jj * pth < tile.h; jj++) for (let ii = 0; ii * ptw < tile.w; ii++) subs.push([ii, jj]);
  if (subs.length > 800) return <rect data-c={q.c} data-r={q.r} x={q.x} y={q.Y} width={tile.w} height={tile.h} fill={t.color} />;
  return (
    <>
      <svg x={q.x} y={q.Y} width={tile.w} height={tile.h} viewBox={`0 0 ${tile.w} ${tile.h}`} overflow="hidden">
        <rect data-c={q.c} data-r={q.r} x="0" y="0" width={tile.w} height={tile.h} fill={jointColor} />
        {subs.map(([ii, jj]) => <rect key={ii + "_" + jj} data-c={q.c} data-r={q.r} x={ii * ptw + jt / 2} y={jj * pth + jt / 2} width={sw_} height={sh_} fill={t.image ? `url(#tp-${t.id}-${q.k})` : t.color} />)}
      </svg>
      <rect x={q.x} y={q.Y} width={tile.w} height={tile.h} fill="none" stroke="#e2711d" strokeWidth={sw / 2} pointerEvents="none" />
    </>
  );
}
// Surbrillance des éléments des autres onglets (Plan : ouvertures et réseaux, Meubles) : empreinte au sol, ou rectangle projeté sur le mur affiché.
function planMarks(items, room, zoneKey, lim) {
  const isFloor = zoneKey === "floor", w = isFloor ? null : wallInfo(room, Number(zoneKey.slice(1))), out = [];
  if (!isFloor && !w) return out;
  items.forEach((it) => {
    const e = it.catalogEntry, base = { uid: it.uid, name: e.name, kind: isPlanEntry(e) ? "plan" : "meuble", band: e.band };
    if (isFloor) {
      const d = e.roundable || e.round ? roundedRectPathD(it.x, it.y, it.width, it.depth, it.u, it.v, it.radii, e.round) : null;
      out.push({ ...base, d, corners: it.corners, pts: it.corners.map((c) => c.x + "," + c.y).join(" "), cx: it.centerX, cy: it.centerY, lab: e.band === "floor" && Math.min(it.width, it.depth) >= 25 });
      return;
    }
    const rel = it.corners.map((c) => ({ a: (c.x - w.A.x) * w.dir.x + (c.y - w.A.y) * w.dir.y, p: (c.x - w.A.x) * w.n.x + (c.y - w.A.y) * w.n.y }));
    const a0 = Math.max(0, Math.min(...rel.map((r) => r.a))), a1 = Math.min(w.L, Math.max(...rel.map((r) => r.a))), z0 = Math.max(0, e.yOffset || 0), z1 = Math.min(lim, (e.yOffset || 0) + e.height);
    if (Math.min(...rel.map((r) => r.p)) > 12 || Math.max(...rel.map((r) => r.p)) < -2 || a1 <= a0 || z1 <= z0) return;
    out.push({ ...base, rect: { x: a0, y: lim - z1, w: a1 - a0, h: z1 - z0 }, cx: (a0 + a1) / 2, cy: lim - (z0 + z1) / 2, lab: a1 - a0 >= 30 && z1 - z0 >= 15 });
  });
  return out;
}
// Plan de pose 2D d'une surface (sol vu de dessus, mur vu de face) : un clic sur un carreau applique le pinceau.
function TilePlan({ room, zoneKey, cfg, byId, openings, onPick, zoom, lotMode, lot, onLot, selectAll, furn, lotFrame }) {
  const [marquee, setMarquee] = useState(null), svgRef = useRef(null), allRef = useRef([]), dragRef = useRef(null);
  useEffect(() => { if (selectAll > 0) onLot(allRef.current, false); }, [selectAll]); // eslint-disable-line react-hooks/exhaustive-deps
  const tile = byId[cfg.tileId], isFloor = zoneKey === "floor", w = isFloor ? null : wallInfo(room, Number(zoneKey.slice(1)));
  if (!tile || (!isFloor && !w)) return null;
  const lim = isFloor ? 0 : Math.max(1, Math.min(room.height, cfg.height ?? room.height));
  const pts = isFloor ? room.vertices.map((v) => [v.x, -v.y]) : [[0, 0], [w.L, 0], [w.L, lim], [0, lim]];
  const disp = isFloor ? room.vertices.map((v) => [v.x, v.y]) : pts.map((q) => [q[0], lim - q[1]]);
  const bx0 = Math.min(...disp.map((q) => q[0])), bx1 = Math.max(...disp.map((q) => q[0])), by0 = Math.min(...disp.map((q) => q[1])), by1 = Math.max(...disp.map((q) => q[1]));
  const fr = zoneFrame(cfg, isFloor), qs = pts.map((q) => toPattern(fr, q[0], q[1])), j = tile.joint / 10, tw = tile.w + j, th = tile.h + j;
  const qx0 = Math.min(...qs.map((q) => q[0])) - tw, qx1 = Math.max(...qs.map((q) => q[0])) + tw, qy0 = Math.min(...qs.map((q) => q[1])) - th, qy1 = Math.max(...qs.map((q) => q[1])) + th;
  const total = Math.ceil((qx1 - qx0) / tw) * Math.ceil((qy1 - qy0) / th);
  if (total > 5000) return <div className="empty">Trop de carreaux pour le plan de pose ({total}). Utilise la vue 3D pour cette surface.</div>;
  const f0 = (isFloor ? 0 : lim) - fr.oy, mat = [fr.c, -fr.s, fr.s, fr.c, fr.ox, f0];
  const proj = (x, Y) => [mat[0] * x + mat[2] * Y + mat[4], mat[1] * x + mat[3] * Y + mat[5]];
  const tile2 = cfg.pattern === "checker" && cfg.tile2Id ? byId[cfg.tile2Id] : null, ov = cfg.overrides || {}, canRot = !!cfg.rand90 && Math.abs(tile.w - tile.h) < 0.01;
  const baseColor = isFloor ? room.floor?.color || DEFAULT_FLOOR.color : room.wallColor || DEFAULT_WALL;
  const used = {}; [tile, tile2, ...Object.values(ov).map((id) => byId[id])].forEach((t) => { if (t) used[t.id] = t; });
  const rects = [];
  patternTiles(cfg, tile, qx0, qx1, qy0, qy1).forEach((p) => {
    const { c, r, w: pw, h: ph } = p, x = p.x, Y = -(p.y + ph);
    const cs = [proj(x, Y), proj(x + pw, Y), proj(x, Y + ph), proj(x + pw, Y + ph)];
    if (Math.max(...cs.map((q) => q[0])) < bx0 || Math.min(...cs.map((q) => q[0])) > bx1 || Math.max(...cs.map((q) => q[1])) < by0 || Math.min(...cs.map((q) => q[1])) > by1) return;
    const o = ov[c + "," + r], none = o === "none", t = none ? null : byId[o] || (tile2 && (((c + r) % 2) + 2) % 2 === 1 ? tile2 : tile);
    const k = none ? 0 : tileTurns(cfg, p, tileRotOf(cfg, c, r, canRot));
    rects.push({ c, r, x, Y, w: pw, h: ph, slot: { x: p.sx, Y: -(p.sy + p.sh), w: p.sw, h: p.sh }, t, none, k, cen: proj(x + pw / 2, Y + ph / 2), same: none || fitsSlot(t, tile, p, k), exc: o !== undefined || !!(cfg.rots && cfg.rots[c + "," + r]) });
  });
  allRef.current = rects.filter((q) => q.cen[0] >= bx0 && q.cen[0] <= bx1 && q.cen[1] >= by0 && q.cen[1] <= by1).map((q) => q.c + "," + q.r);
  const lotSet = new Set(lot || []);
  const svgPt = (e) => { const sv = svgRef.current, pt = sv.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const m = sv.getScreenCTM(); return m ? pt.matrixTransform(m.inverse()) : pt; };
  const clip = isFloor
    ? <polygon points={disp.map((q) => q.join(",")).join(" ")} />
    : wallRects(room, openings, w).filter((q) => q.z0 < lim).map((q, i) => <rect key={i} x={q.x0} y={lim - Math.min(q.z1, lim)} width={q.x1 - q.x0} height={Math.min(q.z1, lim) - q.z0} />);
  const pad = 15, sw = Math.max(tile.w, tile.h) / 40;
  const marks = furn ? planMarks(furn, room, zoneKey, lim) : [], fs = Math.max(5, Math.min(12, (bx1 - bx0) / 35));
  return (
    <svg ref={svgRef} className="tile-plan-svg" viewBox={`${bx0 - pad} ${by0 - pad} ${bx1 - bx0 + 2 * pad} ${by1 - by0 + 2 * pad}`} style={{ width: `${zoom * 100}%`, touchAction: lotMode && lotFrame ? "none" : "auto" }}
      onClick={(e) => { if (lotMode) return; const d = e.target.dataset; if (d && d.c !== undefined) onPick(zoneKey, Number(d.c), Number(d.r)); }}
      onPointerDown={(e) => { if (!lotMode) return; const pt = svgPt(e); dragRef.current = { x: pt.x, y: pt.y, d: e.target.dataset, add: e.shiftKey || e.ctrlKey || e.metaKey, moved: false }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
      onPointerCancel={() => { dragRef.current = null; setMarquee(null); }}
      onPointerMove={(e) => { const d = dragRef.current; if (!d || !lotFrame) return; const pt = svgPt(e); if (Math.hypot(pt.x - d.x, pt.y - d.y) > 2) d.moved = true; if (d.moved) setMarquee({ x0: Math.min(d.x, pt.x), y0: Math.min(d.y, pt.y), x1: Math.max(d.x, pt.x), y1: Math.max(d.y, pt.y) }); }}
      onPointerUp={(e) => {
        const d = dragRef.current; dragRef.current = null; setMarquee(null);
        if (!d) return;
        if (!d.moved) { if (d.d && d.d.c !== undefined) onLot([d.d.c + "," + d.d.r], "toggle"); return; }
        const pt = svgPt(e), x0 = Math.min(d.x, pt.x), x1 = Math.max(d.x, pt.x), y0 = Math.min(d.y, pt.y), y1 = Math.max(d.y, pt.y);
        onLot(rects.filter((q) => q.cen[0] >= x0 && q.cen[0] <= x1 && q.cen[1] >= y0 && q.cen[1] <= y1).map((q) => q.c + "," + q.r), d.add);
      }}>
      <defs>
        <clipPath id="tp-clip">{clip}</clipPath>
        {Object.values(used).filter((t) => t.image).flatMap((t) => [0, 1, 2, 3].map((k) => (
          <pattern key={t.id + k} id={`tp-${t.id}-${k}`} patternUnits="objectBoundingBox" patternContentUnits="objectBoundingBox" width="1" height="1">
            <image href={t.image} x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform={`rotate(${k * 90} .5 .5)`} />
          </pattern>
        )))}
      </defs>
      <g clipPath="url(#tp-clip)">
        <rect x={bx0 - pad} y={by0 - pad} width={bx1 - bx0 + 2 * pad} height={by1 - by0 + 2 * pad} fill={cfg.jointColor || "#b9b6b0"} />
        <g transform={`matrix(${mat.join(" ")})`}>
          {rects.map((q) => {
            const cx = q.x + q.w / 2, cy = q.Y + q.h / 2, m = Math.min(q.w, q.h) * 0.18;
            return (
              <g key={q.c + "," + q.r}>
                {q.none
                  ? <rect data-c={q.c} data-r={q.r} x={q.slot.x} y={q.slot.Y} width={q.slot.w} height={q.slot.h} fill={baseColor} stroke="#9aa5b1" strokeWidth={sw / 3} strokeDasharray={`${sw} ${sw}`} />
                  : q.same
                    ? <rect data-c={q.c} data-r={q.r} x={q.x} y={q.Y} width={q.w} height={q.h} fill={q.t.image ? `url(#tp-${q.t.id}-${q.k})` : q.t.color} stroke={q.exc ? "#e2711d" : "none"} strokeWidth={sw / 2} />
                    : <TileSubgrid q={q} tile={{ w: q.w, h: q.h }} jointColor={cfg.jointColor || "#b9b6b0"} sw={sw} />}
                {lotSet.has(q.c + "," + q.r) && <rect x={q.x} y={q.Y} width={q.w} height={q.h} fill="rgba(31,111,147,0.35)" stroke="#1f6f93" strokeWidth={sw / 1.5} pointerEvents="none" />}
                {!q.none && <path d={`M${cx} ${cy - m} L${cx + m * 0.8} ${cy + m * 0.7} L${cx - m * 0.8} ${cy + m * 0.7} Z`} transform={`rotate(${q.k * 90} ${cx} ${cy})`} fill="#1d2733" opacity="0.4" pointerEvents="none" />}
              </g>
            );
          })}
        </g>
      </g>
      {marks.length > 0 && (
        <g pointerEvents="none">
          {marks.map((m) => {
            const col = m.kind === "plan" ? "#7a3fb0" : "#e2711d", p = { fill: col, fillOpacity: m.band === "floor" ? 0.3 : 0.12, stroke: col, strokeWidth: 2, strokeDasharray: m.band === "floor" ? undefined : "5 3", vectorEffect: "non-scaling-stroke" };
            return m.rect ? <rect key={m.uid} x={m.rect.x} y={m.rect.y} width={m.rect.w} height={m.rect.h} {...p} /> : m.d ? <path key={m.uid} d={m.d} {...p} /> : <polygon key={m.uid} points={m.pts} {...p} />;
          })}
          {marks.filter((m) => m.lab).map((m) => <text key={m.uid} x={m.cx} y={m.cy} textAnchor="middle" dominantBaseline="central" fontSize={fs} fontWeight="600" fill="#1d2733" stroke="#fff" strokeWidth={fs / 4} paintOrder="stroke">{m.name}</text>)}
        </g>
      )}
      {marquee && <rect x={marquee.x0} y={marquee.y0} width={marquee.x1 - marquee.x0} height={marquee.y1 - marquee.y0} fill="rgba(31,111,147,0.12)" stroke="#1f6f93" strokeDasharray={`${sw} ${sw}`} strokeWidth={sw / 3} pointerEvents="none" />}
      <g fill="none" stroke="#1d2733" strokeWidth={sw / 2} pointerEvents="none">{isFloor ? <polygon points={disp.map((q) => q.join(",")).join(" ")} /> : <rect x={0} y={0} width={w.L} height={lim} />}</g>
    </svg>
  );
}
// Matériau carrelé : rotation et décalage appliqués à la matrice UV (coordonnées en mètres).
function makeTileMaterial(cell, cfg, isFloor) {
  const th = ((cfg.rotation || 0) * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
  const ox = (cfg.offX || 0) / 100, oy = ((isFloor ? -1 : 1) * (cfg.offY || 0)) / 100;
  const T = new THREE.Matrix3().set(1, 0, -ox, 0, 1, -oy, 0, 0, 1), Rm = new THREE.Matrix3().set(c, sn, 0, -sn, c, 0, 0, 0, 1);
  const S = new THREE.Matrix3().set(100 / cell.W, 0, -(cell.qx0 || 0) / cell.W, 0, 100 / cell.H, -(cell.qy0 || 0) / cell.H, 0, 0, 1);
  const m = new THREE.Matrix3().copy(S).multiply(Rm).multiply(T);
  // Textures préparées réutilisées tant que l'image et son placement ne changent pas : sinon chaque reconstruction
  // de la scène (un clic de pinceau, un réglage) renverrait toutes les images à la carte graphique.
  const key = m.elements.map((x) => x.toFixed(6)).join(",");
  let byKey = preparedTiles.get(cell);
  if (!byKey) { byKey = new Map(); preparedTiles.set(cell, byKey); }
  let pr = byKey.get(key);
  if (!pr) {
    const prep = (src) => { const t = src.clone(); t.anisotropy = MAX_ANISO; t.matrixAutoUpdate = false; t.matrix.copy(m); t.needsUpdate = true; return t; };
    pr = { map: prep(cell.map), bump: prep(cell.bump), rough: prep(cell.rough) };
    byKey.set(key, pr);
  }
  const mat = new THREE.MeshStandardMaterial({ map: pr.map, bumpMap: pr.bump, bumpScale: 1.2, roughnessMap: pr.rough, roughness: 1, metalness: 0, side: isFloor ? THREE.DoubleSide : THREE.FrontSide });
  mat.userData.sharedMaps = true; // textures possédées par le cache, libérées par pruneTileCache
  return mat;
}
// Quantités par pièce et par surface (m², nombre de carreaux avec chutes).
function polyAreaCm2(v) { let a = 0; v.forEach((p, i) => { const q = v[(i + 1) % v.length]; a += p.x * q.y - q.x * p.y; }); return Math.abs(a) / 2; }
function tilingSummary(rooms, items, tiles) {
  const byId = Object.fromEntries(tiles.map((t) => [t.id, t])), zones = [], totals = {};
  rooms.forEach((room) => {
    const openings = items.filter((it) => it.roomId === room.id).map((it) => computeItemGeometry(it, room.height)).filter(Boolean).filter((it) => isWallOpening(it.catalogEntry));
    const add = (label, key, cfg, areaCm2) => {
      const tile = byId[cfg.tileId];
      if (!tile) return;
      const pitch = (tile.w + tile.joint / 10) * (tile.h + tile.joint / 10), waste = (cfg.rotation || 0) % 90 !== 0 || cfg.pattern === "herring" ? 1.15 : 1.1;
      const ovs = Object.values(cfg.overrides || {}), area = Math.max(0, areaCm2 - ovs.length * pitch);
      const put = (lbl, t, a, cnt) => { zones.push({ room: room.name, label: lbl, tile: t, m2: a / 10000, count: cnt }); totals[t.id] = totals[t.id] || { tile: t, m2: 0, count: 0 }; totals[t.id].m2 += a / 10000; totals[t.id].count += cnt; };
      put(label, tile, area, Math.ceil((area / pitch) * waste));
      const per = {}; ovs.forEach((v) => { if (byId[v] && v !== tile.id) per[v] = (per[v] || 0) + 1; });
      Object.entries(per).forEach(([id, nn]) => { const t = byId[id], pt = (t.w + t.joint / 10) * (t.h + t.joint / 10); put(label + " (exceptions)", t, nn * pitch, Math.ceil(((nn * pitch) / pt) * waste)); });
    };
    const fl = room.tiling?.floor;
    if (fl) add("Sol", "floor", fl, polyAreaCm2(room.vertices));
    Object.entries(room.tiling?.walls || {}).forEach(([i, cfg]) => {
      const w = wallInfo(room, Number(i));
      if (!w || !cfg) return;
      const lim = Math.max(1, Math.min(room.height, cfg.height ?? room.height));
      const area = wallRects(room, openings, w).reduce((a, r) => a + Math.max(0, Math.min(r.z1, lim) - r.z0) * (r.x1 - r.x0), 0);
      add(`Mur ${Number(i) + 1}`, `w${i}`, cfg, area);
    });
  });
  return { zones, totals: Object.values(totals) };
}
// --- Calepinage automatique du sol : dispositions générées avec les carreaux cochés du catalogue (pose droite, rotation 0°) ---
const AUTO_STYLES = [["semis", "Semis d'accents"], ["kal", "Kaléidoscope"], ["damier", "Damier"], ["bandes", "Bandes"], ["diag", "Diagonales"], ["rosace", "Rosace centrale"], ["cadre", "Cadre"], ["tapis", "Tapis"], ["alea", "Aléatoire maîtrisé"]];
// Cases (c, r) du sol couvertes par la pièce, avec anneaux depuis les murs ; offX/offY = point de départ de la pose.
function autoFloorLayout(room, tile) {
  const V = room.vertices, j = tile.joint / 10, tw = tile.w + j, th = tile.h + j, mod = (a, b) => ((a % b) + b) % b;
  const xs = V.map((v) => v.x), ys = V.map((v) => v.y), bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  const cxm = (bx0 + bx1) / 2, cym = (by0 + by1) / 2, N = 6;
  function build(offX, offY) {
    const raw = [];
    for (let r = Math.floor((offY - by1 - tile.h - j) / th) - 1; r <= Math.ceil((offY - by0 + th) / th) + 1; r++) {
      for (let c = Math.floor((bx0 - offX - tw) / tw); c <= Math.ceil((bx1 - offX) / tw); c++) {
        const x0 = c * tw + j / 2 + offX, y0 = offY - r * th - j / 2 - tile.h;
        if (x0 > bx1 || x0 + tile.w < bx0 || y0 > by1 || y0 + tile.h < by0) continue;
        let n = 0;
        for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) if (pointInPoly({ x: x0 + ((a + 0.5) / N) * tile.w, y: y0 + ((b + 0.5) / N) * tile.h }, V)) n++;
        if (n) raw.push({ c, r, x: x0, y: y0, frac: n / (N * N) });
      }
    }
    let sl = 0, cut = 0; raw.forEach((q) => { if (q.frac < 0.96) { cut++; if (q.frac < 0.22) sl++; } });
    return { raw, score: sl * 30 + cut };
  }
  const xo = [mod(cxm - tile.w / 2 - j / 2, tw), mod(cxm, tw), 0], yo = [mod(cym + j / 2 + tile.h / 2, th), mod(cym - j / 2, th), 0];
  let best = null, offX = 0, offY = 0;
  xo.forEach((ox) => yo.forEach((oy) => { const b = build(ox, oy); if (!best || b.score < best.score - 1e-9) { best = b; offX = ox; offY = oy; } }));
  const raw = best.raw;
  if (!raw.length || raw.length > 3000) return null;
  const cmin = Math.min(...raw.map((q) => q.c)), cmax = Math.max(...raw.map((q) => q.c)), rmin = Math.min(...raw.map((q) => q.r)), rmax = Math.max(...raw.map((q) => q.r));
  const cols = cmax - cmin + 1, rows = rmax - rmin + 1, cells = [];
  for (let gr = 0; gr < rows; gr++) for (let gc = 0; gc < cols; gc++) cells.push({ gr, gc, inRoom: false, ring: -1, dx: 0, dy: 0, dir: 0 });
  raw.forEach((q) => {
    const gc = q.c - cmin, gr = rmax - q.r, k = cells[gr * cols + gc];
    Object.assign(k, { inRoom: true, c: q.c, r: q.r, x: q.x, y: q.y, cut: q.frac < 0.96, dx: (q.x + tile.w / 2 - cxm) / tw, dy: (q.y + tile.h / 2 - cym) / th });
  });
  const d8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]], get = (r, c) => (r < 0 || c < 0 || r >= rows || c >= cols ? null : cells[r * cols + c]);
  const out = (r, c) => { const n = get(r, c); return !n || !n.inRoom; }, q = [];
  cells.forEach((k) => {
    if (!k.inRoom) return;
    for (let z = 0; z < 8; z++) if (out(k.gr + d8[z][0], k.gc + d8[z][1])) { k.ring = 0; q.push(k); break; }
    let d = -1;
    if (out(k.gr - 1, k.gc)) d = 0; else if (out(k.gr, k.gc + 1)) d = 1; else if (out(k.gr + 1, k.gc)) d = 2; else if (out(k.gr, k.gc - 1)) d = 3;
    k.dir = d < 0 ? 0 : d;
  });
  for (let h = 0; h < q.length; h++) for (let z = 0; z < 8; z++) { const n = get(q[h].gr + d8[z][0], q[h].gc + d8[z][1]); if (n && n.inRoom && n.ring < 0) { n.ring = q[h].ring + 1; q.push(n); } }
  return { cells, cols, rows, offX, offY, tile, bx0, bx1, by0, by1 };
}
// Affecte un carreau (id du catalogue) et une orientation (quarts de tour) à chaque case, selon un style et une graine.
function autoGen(style, seed, L, P, square) {
  const R = seededRng(seed), pick = (a) => a[Math.floor(R() * a.length)], cells = L.cells, cl = L.cols, out = new Array(cells.length).fill(null);
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const par = (n) => ((n % 2) + 2) % 2, KMAP = [[0, 1], [3, 2]];
  const T = (id, r) => ({ id, r: square ? (((r || 0) % 4) + 4) % 4 : par(r || 0) * 2 });
  const inR = (f) => cells.forEach((c, i) => { out[i] = c.inRoom ? f(c, i) : null; });
  const other = (x) => (P.length > 1 ? pick(P.filter((y) => y !== x)) : x);
  const nbr = (c, dr, dc) => { const r = c.gr + dr, k = c.gc + dc; return r < 0 || k < 0 || r >= L.rows || k >= cl ? null : out[r * cl + k]; };
  const kal = (c, a, b) => { const s = Math.floor(c.dx + 1e-6), t = Math.floor(c.dy + 1e-6); return T(par(Math.floor(s / 2) + Math.floor(t / 2)) ? b : a, KMAP[par(t)][par(s)]); };
  const sprinkle = (base, ids, dens) => cells.forEach((c, i) => {
    if (!c.inRoom) { out[i] = null; return; }
    let t = T(base, 0);
    if (!c.cut && c.ring > 0 && R() < dens && [[-1, 0], [0, -1], [-1, -1], [-1, 1]].every((d) => { const n = nbr(c, d[0], d[1]); return !n || n.id === base; })) t = T(pick(ids), Math.floor(R() * 4));
    out[i] = t;
  });
  const seq = (n) => { const s = []; for (let i = 0; i < n; i++) s.push(i && P.length > 1 ? pick(P.filter((x) => x !== s[i - 1])) : pick(P)); return s; };
  const a0 = pick(P), b0 = other(a0), acc = P.length > 1 ? P.filter((x) => x !== a0) : P;
  if (P.length === 1 && style !== "alea") style = "kal";
  if (style === "semis") sprinkle(a0, shuffle(acc).slice(0, 1 + Math.floor(R() * 3)), 0.09 + R() * 0.1);
  else if (style === "kal") inR((c) => kal(c, a0, b0));
  else if (style === "damier") { const rule = Math.floor(R() * 3); inR((c) => T(par(c.gr + c.gc) ? b0 : a0, rule === 0 ? 0 : rule === 1 ? KMAP[par(c.gr)][par(c.gc)] : par(c.gc) * 2)); }
  else if (style === "bandes" || style === "diag") {
    const s = seq(pick([2, 3, 4]) * 2), vert = R() < 0.5, rl = Math.floor(R() * 3);
    inR((c) => { const idx = style === "diag" ? ((c.gr + c.gc) % s.length + s.length) % s.length : (vert ? c.gc : c.gr) % s.length; return T(s[idx], rl === 0 ? 0 : rl === 1 ? KMAP[par(c.gr)][par(c.gc)] : idx); });
  } else if (style === "rosace") {
    const R0 = pick([2, 3, 4]), ring = pick(P);
    sprinkle(a0, shuffle(acc).slice(0, 1 + Math.floor(R() * 2)), 0.04 + R() * 0.04);
    cells.forEach((c, i) => {
      if (!c.inRoom) return;
      const d = Math.max(Math.abs(c.dx), Math.abs(c.dy));
      if (d <= R0 - 0.5 + 1e-6) out[i] = kal(c, b0, a0); else if (d <= R0 + 0.5 + 1e-6) out[i] = T(ring, 0);
    });
  } else if (style === "cadre" || style === "tapis") {
    const dark = pick(P), lite = other(dark), third = pick(P), mF = pick(P), mG = pick(P), fieldKal = R() < 0.6, deep = style === "tapis";
    inR((c) => {
      const rg = c.ring;
      if (rg === 0) return T(dark, 0);
      if (rg === 1) return T(mF, c.dir);
      if (rg === 2) return T(deep ? third : dark, 0);
      if (rg === 3 && deep) return T(mG, c.dir);
      if (rg === 4 && deep) return T(lite, 0);
      return fieldKal ? kal(c, a0, b0) : T(lite, 0);
    });
  } else {
    const ids = shuffle(P).slice(0, Math.min(5, P.length)), cnt = {};
    inR((c) => {
      let t = null;
      for (let k = 0; k < 24 && !t; k++) {
        const id = pick(ids), r = Math.floor(R() * 4), l = nbr(c, 0, -1), u = nbr(c, -1, 0);
        if ((l && l.id === id && (ids.length < 2 || l.r === T(id, r).r)) || (u && u.id === id && (ids.length < 2 || u.r === T(id, r).r))) continue;
        if ((cnt[id] || 0) > (cells.length / ids.length) * 1.5) continue;
        t = T(id, r);
      }
      if (!t) t = T(pick(ids), 0);
      cnt[t.id] = (cnt[t.id] || 0) + 1;
      return t;
    });
  }
  return out;
}
// Convertit une disposition en réglages de zone : carreau de base = le plus fréquent ; les autres deviennent des exceptions.
function autoToZone(L, assign) {
  const cnt = {}; assign.forEach((a) => { if (a) cnt[a.id] = (cnt[a.id] || 0) + 1; });
  const baseId = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0], overrides = {}, rots = {};
  L.cells.forEach((c, i) => { const a = assign[i]; if (!a) return; const k = c.c + "," + c.r; if (a.id !== baseId) overrides[k] = a.id; if (a.r) rots[k] = a.r; });
  return { baseId, overrides, rots };
}
// Miniature d'une disposition (canvas) avec les vraies photos des carreaux.
function AutoThumb({ room, L, assign, byId, jointColor, onClick, label, furn, active }) {
  const ref = useRef(null);
  useEffect(() => {
    let dead = false;
    (async () => {
      const cv = ref.current; if (!cv) return;
      const ids = [...new Set(assign.filter(Boolean).map((a) => a.id))], imgs = {};
      await Promise.all(ids.map(async (id) => { imgs[id] = await loadTileImage(byId[id]); }));
      if (dead) return;
      const pad = 8, W = L.bx1 - L.bx0 + 2 * pad, H = L.by1 - L.by0 + 2 * pad, cw = 240, k = cw / W;
      cv.width = cw; cv.height = Math.max(2, Math.round(H * k));
      const g = cv.getContext("2d"), path = () => { g.beginPath(); room.vertices.forEach((v, i) => (i ? g.lineTo(v.x, v.y) : g.moveTo(v.x, v.y))); g.closePath(); };
      g.setTransform(k, 0, 0, k, -(L.bx0 - pad) * k, -(L.by0 - pad) * k);
      g.fillStyle = "#f4f6f8"; g.fillRect(L.bx0 - pad, L.by0 - pad, W, H);
      g.save(); path(); g.clip();
      g.fillStyle = jointColor; g.fillRect(L.bx0, L.by0, L.bx1 - L.bx0, L.by1 - L.by0);
      const t0 = L.tile;
      L.cells.forEach((c, i) => {
        const a = assign[i]; if (!a) return;
        const t = byId[a.id], im = imgs[a.id];
        g.save(); g.translate(c.x + t0.w / 2, c.y + t0.h / 2); g.rotate((a.r * Math.PI) / 2);
        if (im) g.drawImage(im, -t0.w / 2, -t0.h / 2, t0.w, t0.h); else { g.fillStyle = t.color; g.fillRect(-t0.w / 2, -t0.h / 2, t0.w, t0.h); }
        g.restore();
      });
      (furn || []).forEach((m) => {
        const col = m.kind === "plan" ? "#7a3fb0" : "#e2711d", pp = m.d ? new Path2D(m.d) : new Path2D();
        if (!m.d) { m.corners.forEach((c, i) => (i ? pp.lineTo(c.x, c.y) : pp.moveTo(c.x, c.y))); pp.closePath(); }
        g.globalAlpha = 0.32; g.fillStyle = col; g.fill(pp); g.globalAlpha = 1; g.lineWidth = 1.5 / k; g.strokeStyle = col; g.stroke(pp);
      });
      g.restore();
      path(); g.lineWidth = 1.8 / k; g.strokeStyle = "#2b3440"; g.stroke();
    })();
    return () => { dead = true; };
  }, [room.vertices, L, assign, byId, jointColor, furn]);
  return <button className={`auto-thumb ${active ? "active" : ""}`} onClick={onClick} title="Appliquer cette disposition au sol"><canvas ref={ref} /><span>{label}</span></button>;
}
// Réduit une photo de carreau (JPEG ≤ 384 px) pour tenir dans le stockage local.
function fileToTileImage(file, maxPx = 384) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, maxPx / Math.max(im.width, im.height)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.85));
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("image")); };
    im.src = url;
  });
}
// Import d'un calepinage "simulateur-carrelage" (JSON : textures en photo, grille rows×cols de { tex, rot° },
// edges = part visible en % des carreaux coupés sur chaque bord). La taille des carreaux n'y figure pas : elle est demandée.
function parseSimulateurCarrelage(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.grid) || !Array.isArray(data.textures)) return null;
  if (data.application && data.application !== "simulateur-carrelage") return null;
  const rows = data.grid.length, cols = Math.max(0, ...data.grid.map((r) => (Array.isArray(r) ? r.length : 0)));
  if (!rows || !cols) return null;
  const textures = data.textures.filter((t) => t && t.id && typeof t.dataUrl === "string" && t.dataUrl.startsWith("data:image/"));
  const pct = (v) => (Number.isFinite(Number(v)) ? Math.max(1, Math.min(100, Number(v))) / 100 : 1);
  const e = data.edges || {};
  const cells = data.grid.map((r) => (Array.isArray(r) ? r : []).map((c) => (c && c.tex ? { tex: String(c.tex), q: ((Math.round((Number(c.rot) || 0) / 90) % 4) + 4) % 4 } : null)));
  return { rows, cols, textures, cells, edges: { left: pct(e.left), right: pct(e.right), top: pct(e.top), bottom: pct(e.bottom) } };
}
// Pivote tout le calepinage importé d'un quart de tour (cw = sens horaire sur le plan) : cases, orientation de chaque carreau et bords coupés.
function rotateSimulateurCarrelage(sc, cw) {
  const { rows, cols, cells, edges: e } = sc, out = [];
  for (let k = 0; k < cols; k++) {
    const row = [];
    for (let i = 0; i < rows; i++) {
      const c = cw ? cells[rows - 1 - i]?.[k] : cells[i]?.[cols - 1 - k];
      row.push(c ? { tex: c.tex, q: (c.q + (cw ? 1 : 3)) % 4 } : null);
    }
    out.push(row);
  }
  const edges = cw ? { top: e.left, right: e.top, bottom: e.right, left: e.bottom } : { top: e.right, left: e.top, bottom: e.left, right: e.bottom };
  return { ...sc, rows: cols, cols: rows, cells: out, edges };
}
// Import CSV (nom;largeur;hauteur;joint;couleur) — séparateur ; , ou tabulation, virgule décimale acceptée.
function parseTilesCSV(text) {
  const out = [];
  text.split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return;
    const sep = line.includes(";") ? ";" : line.includes("\t") ? "\t" : ",";
    const f = line.split(sep).map((x) => x.trim().replace(/^"|"$/g, ""));
    const num = (v) => parseFloat(String(v ?? "").replace(",", "."));
    const w = num(f[1]), h = num(f[2]);
    if (!f[0] || !(w > 0) || !(h > 0)) return; // en-tête ou ligne invalide
    const j = num(f[3]);
    out.push({ id: uid(), name: f[0], w, h, joint: Number.isFinite(j) ? j : 3, color: /^#[0-9a-f]{6}$/i.test(f[4] || "") ? f[4] : "#b9b6b0", finish: /brill/i.test(f[5] || "") ? "brillant" : "mat", image: null });
  });
  return out;
}

// Boîtes (repère de l'objet) d'un objet placé : ses "parts" si le catalogue en définit, sinon une boîte unique.
// `all` = les objets de la pièce (pour percer les plans de travail et creuser les caissons sous un évier).
function itemBoxes(item, all = []) {
  const e = item.catalogEntry;
  if (isWorktop(e)) return worktopBoxes(item, all);
  if (isCutout(e)) return cutoutBoxes(item, all);
  const boxes = e.parts ? e.parts(item.width, item.depth) : [mbBox(0, 0, 0, item.width, e.height, item.depth, e.color)];
  return carveSinkCavities(item, boxes, all);
}
function hexToRgb01(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------------------------------------------------------------------------
// Export 3D — GLTF minimal (boîtes positionnées/rotées) de la pièce active
// ---------------------------------------------------------------------------
function exportGLTF(items, format = "gltf") {
  const chunks = [];
  let byteOffset = 0;
  const bufferViews = [], accessors = [], meshes = [], nodes = [], materials = [];
  const materialIndexByColor = {};

  items.forEach((item, i) => {
    const primitives = [];
    itemBoxes(item, items).forEach((box) => {
    const { positions, normals, indices } = (box.cyl ? buildCylArrays : buildBoxArrays)(box.w / 100, box.h / 100, box.d / 100);
    for (let v = 0; v < positions.length; v += 3) { positions[v] += box.x / 100; positions[v + 1] += box.y / 100; positions[v + 2] += box.z / 100; }

    const posBytes = new Uint8Array(positions.buffer);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: posBytes.length, target: 34962 });
    const posViewIdx = bufferViews.length - 1; byteOffset += posBytes.length; chunks.push(posBytes);

    const normBytes = new Uint8Array(normals.buffer);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: normBytes.length, target: 34962 });
    const normViewIdx = bufferViews.length - 1; byteOffset += normBytes.length; chunks.push(normBytes);

    const idxBytes = new Uint8Array(indices.buffer);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: idxBytes.length, target: 34963 });
    const idxViewIdx = bufferViews.length - 1; byteOffset += idxBytes.length; chunks.push(idxBytes);

    let minP = [Infinity, Infinity, Infinity], maxP = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < positions.length; v += 3) {
      for (let k = 0; k < 3; k++) { minP[k] = Math.min(minP[k], positions[v + k]); maxP[k] = Math.max(maxP[k], positions[v + k]); }
    }
    accessors.push({ bufferView: posViewIdx, componentType: 5126, count: positions.length / 3, type: "VEC3", min: minP, max: maxP });
    const posAcc = accessors.length - 1;
    accessors.push({ bufferView: normViewIdx, componentType: 5126, count: normals.length / 3, type: "VEC3" });
    const normAcc = accessors.length - 1;
    accessors.push({ bufferView: idxViewIdx, componentType: 5123, count: indices.length, type: "SCALAR" });
    const idxAcc = accessors.length - 1;

    const color = box.alpha != null ? `${box.color}|${box.alpha}` : box.color;
    if (!(color in materialIndexByColor)) {
      materials.push({
        name: item.catalogEntry.name,
        pbrMetallicRoughness: { baseColorFactor: [...hexToRgb01(box.color), box.alpha ?? 1], metallicFactor: 0.05, roughnessFactor: 0.8 },
        ...(box.alpha != null ? { alphaMode: "BLEND", doubleSided: true } : {}),
      });
      materialIndexByColor[color] = materials.length - 1;
    }
    primitives.push({ attributes: { POSITION: posAcc, NORMAL: normAcc }, indices: idxAcc, material: materialIndexByColor[color] });
    });
    meshes.push({ name: `${item.catalogEntry.name}_${i}`, primitives });

    const half = item.angleRad / 2;
    nodes.push({ name: `${item.catalogEntry.name}_${i}`, mesh: meshes.length - 1, translation: [item.centerX / 100, item.catalogEntry.yOffset / 100, item.centerY / 100], rotation: [0, Math.sin(half), 0, Math.cos(half)] });
  });

  const totalLength = chunks.reduce((s, c) => s + c.length, 0);
  const bin = new Uint8Array(totalLength);
  let off = 0;
  chunks.forEach((c) => { bin.set(c, off); off += c.length; });
  const gltfBase = {
    asset: { version: "2.0", generator: "kitchen-designer-prototype" },
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes, meshes, materials,
    bufferViews, accessors,
  };
  let blob, ext;
  if (format === "glb") {
    // GLB : en-tête (12 octets) + bloc JSON + bloc binaire, chaque bloc aligné sur 4 octets
    const json = new TextEncoder().encode(JSON.stringify({ ...gltfBase, buffers: [{ byteLength: totalLength }] }));
    const jsonLen = json.length + ((4 - (json.length % 4)) % 4);
    const binLen = totalLength + ((4 - (totalLength % 4)) % 4);
    const glb = new Uint8Array(12 + 8 + jsonLen + 8 + binLen);
    const dv = new DataView(glb.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.length, true);
    dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4e4f534a, true);
    glb.set(json, 20); glb.fill(0x20, 20 + json.length, 20 + jsonLen);
    const binStart = 20 + jsonLen;
    dv.setUint32(binStart, binLen, true); dv.setUint32(binStart + 4, 0x004e4942, true);
    glb.set(bin, binStart + 8);
    blob = new Blob([glb], { type: "model/gltf-binary" }); ext = "glb";
  } else {
    let binaryStr = "";
    for (let i = 0; i < bin.length; i++) binaryStr += String.fromCharCode(bin[i]);
    const gltf = { ...gltfBase, buffers: [{ byteLength: totalLength, uri: `data:application/octet-stream;base64,${btoa(binaryStr)}` }] };
    blob = new Blob([JSON.stringify(gltf, null, 2)], { type: "model/gltf+json" }); ext = "gltf";
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `piece_${timestamp()}.${ext}`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Export plan pro — SVG vectoriel, toutes les pièces empilées, cotes + symboles
// ---------------------------------------------------------------------------
function exportFloorPlanSVG(rooms, items) {
  const perRoom = rooms.map((room) => {
    const xs = room.vertices.map((v) => v.x), ys = room.vertices.map((v) => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const roomItems = items.filter((it) => it.roomId === room.id).map((it) => computeItemGeometry(it, room.height)).filter(Boolean);
    return { room, minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY, items: roomItems, area: shoelaceAreaM2(room.vertices) };
  });

  const padOut = 120, gapBetweenRooms = 100, titleHeight = 60;
  const totalWidth = Math.max(...perRoom.map((r) => r.w)) + padOut * 2;
  const totalHeight = perRoom.reduce((s, r) => s + r.h + titleHeight + gapBetweenRooms, 0) + padOut;

  let defs = "";
  let body = "";
  let cursorY = padOut;
  perRoom.forEach(({ room, minX, minY, w, h, items: roomItems, area }, roomIdx) => {
    const ox = -minX + padOut, oy = -minY + cursorY + titleHeight;
    const tr = (p) => ({ x: p.x + ox, y: p.y + oy });

    const floor = room.floor && room.floor.type !== "none" ? room.floor : null;
    const patternId = `floorpat-${roomIdx}`;
    const trVerts = room.vertices.map((v) => tr(v));
    const trXs = trVerts.map((v) => v.x), trYs = trVerts.map((v) => v.y);

    body += `<text x="${padOut}" y="${cursorY + 20}" font-family="monospace" font-size="16" font-weight="bold" fill="#111">${room.name} — ${area} m²</text>`;
    if (floor && floor.type === "parquet-batonrompu") {
      const hb = buildHerringboneSVGString(floor, `floorclip-${roomIdx}`, trVerts, Math.min(...trXs), Math.min(...trYs), Math.max(...trXs), Math.max(...trYs));
      defs += hb.clipDef;
      body += hb.body;
      body += `<polygon points="${trVerts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#111" stroke-width="6" stroke-linejoin="round"/>`;
    } else {
      const floorFill = floor ? `url(#${patternId})` : "#fff";
      if (floor) defs += buildFloorPatternDefString(patternId, floor);
      body += `<polygon points="${trVerts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="${floorFill}" stroke="#111" stroke-width="6" stroke-linejoin="round"/>`;
    }

    roomEdges(room.vertices).forEach((wl) => {
      const A = tr(wl.A), B = tr(wl.B);
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      const lx = mx + wl.normal.x * 22, ly = my + wl.normal.y * 22;
      body += `<text x="${lx}" y="${ly}" font-family="monospace" font-size="11" text-anchor="middle" fill="#111">${(wl.length / 100).toFixed(2)} m</text>`;
    });

    roomItems.forEach((item) => {
      const isWall = item.catalogEntry.band === "wall";
      const isOpening = item.catalogEntry.band === "opening";
      const shifted = { ...item, centerX: item.centerX + ox, centerY: item.centerY + oy };
      if (item.catalogEntry.roundable || item.catalogEntry.round) {
        const d = roundedRectPathD(shifted.centerX, shifted.centerY, item.width, item.depth, item.u, item.v, item.radii, item.catalogEntry.round);
        body += `<path d="${d}" fill="${item.catalogEntry.color}" fill-opacity="0.55" stroke="#111" stroke-width="1.2"/>`;
      } else {
        const corners = item.corners.map((c) => tr(c));
        const fill = isOpening ? "#fff" : isWall ? "none" : item.catalogEntry.color;
        const fillOpacity = isOpening || isWall ? 1 : 0.35;
        body += `<polygon points="${corners.map((c) => `${c.x},${c.y}`).join(" ")}" fill="${fill}" fill-opacity="${fillOpacity}" stroke="#111" stroke-width="${isWall ? 0.8 : 1.2}" ${isWall ? 'stroke-dasharray="4,3"' : ""}/>`;
      }
      getSymbolShapes(shifted).forEach((s) => { body += buildShapeElement(s); });
      if (item.width > 25) {
        const c = tr({ x: item.centerX, y: item.centerY });
        body += `<text x="${c.x}" y="${c.y + 3}" font-family="monospace" font-size="8" text-anchor="middle" fill="#111">${item.catalogEntry.name}</text>`;
      }
    });

    cursorY += h + titleHeight + gapBetweenRooms;
  });

  const now = new Date();
  body += `<text x="${padOut}" y="${totalHeight - 20}" font-family="monospace" font-size="10" fill="#555">Cotes en mètres · ${now.toLocaleDateString("fr-FR")} · document de travail, non contractuel</text>`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}">\n<defs>${defs}</defs>\n<rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="#ffffff"/>\n${body}\n</svg>`;

  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `plan_appartement_${timestamp()}.svg`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Liste de matériel — CSV regroupé par article identique, toutes pièces confondues
// ---------------------------------------------------------------------------
function csvCell(value) {
  const s = String(value ?? "");
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function exportMaterialsCSV(rooms, items) {
  const roomNameById = Object.fromEntries(rooms.map((r) => [r.id, r.name]));
  const groups = {};
  const order = GROUPS;
  items.forEach((item) => {
    const entry = catalogById[item.catalogId];
    if (!entry) return;
    const width = item.width ?? entry.defaultWidth, depth = item.depth ?? entry.defaultDepth;
    const key = `${entry.group}|${entry.name}|${width}|${depth}|${entry.height}`;
    if (!groups[key]) {
      groups[key] = { category: entry.group, name: entry.name, width, depth, height: entry.height, qty: 0, roundable: !!(entry.roundable || entry.round), rooms: [] };
    }
    groups[key].qty += 1;
    const roomName = roomNameById[item.roomId] || "?";
    if (!groups[key].rooms.includes(roomName)) groups[key].rooms.push(roomName);
  });

  const rows = [["Catégorie", "Désignation", "Largeur (cm)", "Profondeur (cm)", "Hauteur (cm)", "Quantité", "Surface unitaire (m²)", "Pièce(s)", "Prix unitaire (€)", "Prix total (€)"]];
  Object.values(groups)
    .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name))
    .forEach((g) => {
      const surface = g.roundable ? ((g.width * g.depth) / 10000).toFixed(2) : "";
      rows.push([g.category, g.name, g.width, g.depth, g.height, g.qty, surface, g.rooms.join(", "), "", ""]);
    });

  const csv = rows.map((r) => r.map(csvCell).join(";")).join("\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `liste_materiel_${timestamp()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Export / import de projet — JSON réimportable pour partager un design
// ---------------------------------------------------------------------------
function exportProjectJSON(state) {
  const data = { format: "atelier-cuisine", version: 2, savedAt: new Date().toISOString(), ...state };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `projet_${timestamp()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Persistance locale (localStorage) — plusieurs projets, chargement auto
// ---------------------------------------------------------------------------
const LS_PROJECTS = "atelier-cuisine-projects-v2";
const LS_ACTIVE = "atelier-cuisine-active-v2";
// Anciennes clés (v1 : une seule pièce, meubles rattachés aux murs) — utilisées
// une seule fois pour récupérer les projets existants si le v2 est vide.
const LS_PROJECTS_LEGACY = "atelier-cuisine-projects-v1";
const LS_ACTIVE_LEGACY = "atelier-cuisine-active-v1";

function makeBlankProject(name) {
  const roomId = uid();
  return {
    id: uid(), name, savedAt: new Date().toISOString(),
    rooms: [{ id: roomId, name: "Cuisine", vertices: DEFAULT_VERTICES, height: 240, floor: { ...DEFAULT_FLOOR } }],
    items: [], tiles: [],
  };
}

// --- migration de l'ancien format (v1 : une seule pièce, meubles rattachés
// aux murs) vers le nouveau (v2 : plusieurs pièces, tout en coordonnées libres) ---
function legacyWallGeom(A, B, orient) {
  const dx = B.x - A.x, dy = B.y - A.y;
  const length = Math.hypot(dx, dy) || 1;
  const dir = { x: dx / length, y: dy / length };
  const normal = orient > 0 ? { x: -dir.y, y: dir.x } : { x: dir.y, y: -dir.x };
  return { A, B, dir, normal };
}
function legacyOrientation(vertices) {
  let s = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s >= 0 ? 1 : -1;
}
function migrateLegacyProject(p) {
  const vertices = Array.isArray(p.vertices) && p.vertices.length >= 3 ? p.vertices : DEFAULT_VERTICES;
  const roomId = uid();
  const room = { id: roomId, name: "Cuisine", vertices, height: typeof p.roomHeight === "number" ? p.roomHeight : 240, floor: { ...DEFAULT_FLOOR } };
  const items = [];
  const orient = legacyOrientation(vertices);
  const walls = vertices.map((A, i) => legacyWallGeom(A, vertices[(i + 1) % vertices.length], orient));
  (Array.isArray(p.placements) ? p.placements : []).forEach((pl) => {
    const wall = walls[Math.min(pl.wallIndex || 0, walls.length - 1)];
    const entry = catalogById[pl.catalogId];
    if (!wall || !entry) return;
    const depth = pl.depth ?? entry.defaultDepth;
    const width = pl.width ?? entry.defaultWidth;
    const flip = p.wallFlips && p.wallFlips[pl.wallIndex] ? -1 : 1;
    const centerAlong = (pl.offset || 0) + width / 2;
    const baseX = wall.A.x + wall.dir.x * centerAlong;
    const baseY = wall.A.y + wall.dir.y * centerAlong;
    const pushDist = depth / 2 + (pl.standoff || 0);
    const x = baseX + wall.normal.x * flip * pushDist;
    const y = baseY + wall.normal.y * flip * pushDist;
    const angleDeg = (Math.atan2(wall.dir.y, wall.dir.x) * 180) / Math.PI;
    items.push({ uid: pl.uid || uid(), catalogId: pl.catalogId, roomId, x, y, width, depth, angleDeg, radii: [0, 0, 0, 0] });
  });
  (Array.isArray(p.freeItems) ? p.freeItems : Array.isArray(p.worktops) ? p.worktops : []).forEach((fi) => {
    const catalogId = fi.typeId || "worktop"; // "worktop" existait déjà comme id de catalogue
    if (!catalogById[catalogId]) return;
    items.push({ uid: fi.uid || uid(), catalogId, roomId, x: fi.x || 0, y: fi.y || 0, width: fi.width, depth: fi.depth, angleDeg: fi.angleDeg || 0, radii: fi.radii || [0, 0, 0, 0] });
  });
  return { id: p.id || uid(), name: p.name || "Cuisine", savedAt: p.savedAt || new Date().toISOString(), rooms: [room], items };
}
// Garantit une forme de projet toujours valide, migrant l'ancien format au passage.
function normalizeProject(p) {
  if (!p || typeof p !== "object") return makeBlankProject("Cuisine");
  if (Array.isArray(p.rooms) && Array.isArray(p.items)) {
    const rooms = p.rooms.map((r) => ({
      id: r.id || uid(),
      name: r.name || "Pièce",
      vertices: Array.isArray(r.vertices) && r.vertices.length >= 3 ? r.vertices : DEFAULT_VERTICES,
      height: typeof r.height === "number" ? r.height : 240,
      floor: r.floor && typeof r.floor === "object" ? { ...DEFAULT_FLOOR, ...r.floor } : { ...DEFAULT_FLOOR },
      wallColor: typeof r.wallColor === "string" ? r.wallColor : DEFAULT_WALL,
      ...(r.tiling && typeof r.tiling === "object" ? { tiling: r.tiling } : {}),
    }));
    const finalRooms = rooms.length ? rooms : [{ id: uid(), name: "Cuisine", vertices: DEFAULT_VERTICES, height: 240, floor: { ...DEFAULT_FLOOR } }];
    const roomIds = new Set(finalRooms.map((r) => r.id));
    const fallbackRoomId = finalRooms[0].id;
    const items = p.items
      .filter((it) => catalogById[it.catalogId])
      .map((it) => ({
        uid: it.uid || uid(),
        catalogId: it.catalogId,
        roomId: roomIds.has(it.roomId) ? it.roomId : fallbackRoomId,
        x: typeof it.x === "number" ? it.x : 0,
        y: typeof it.y === "number" ? it.y : 0,
        width: typeof it.width === "number" ? it.width : catalogById[it.catalogId].defaultWidth,
        depth: typeof it.depth === "number" ? it.depth : catalogById[it.catalogId].defaultDepth,
        angleDeg: typeof it.angleDeg === "number" ? it.angleDeg : 0,
        radii: Array.isArray(it.radii) ? it.radii : [0, 0, 0, 0],
        ...(typeof it.topHeight === "number" ? { topHeight: it.topHeight } : {}),
      }));
    return { id: p.id || uid(), name: p.name || "Projet", savedAt: p.savedAt || new Date().toISOString(), rooms: finalRooms, items, tiles: normalizeTiles(p.tiles) };
  }
  return migrateLegacyProject(p);
}
function loadStore() {
  try {
    const raw = localStorage.getItem(LS_PROJECTS);
    if (raw) {
      const projects = JSON.parse(raw);
      const activeId = localStorage.getItem(LS_ACTIVE);
      return { projects, activeId };
    }
    // Rien sous la clé v2 : on récupère une éventuelle sauvegarde v1 (ancien
    // format, une seule pièce) et on la migre une fois pour toutes.
    const legacyRaw = localStorage.getItem(LS_PROJECTS_LEGACY);
    if (legacyRaw) {
      const legacyProjects = JSON.parse(legacyRaw);
      const projects = {};
      Object.keys(legacyProjects || {}).forEach((id) => {
        const migrated = normalizeProject(legacyProjects[id]);
        projects[migrated.id] = migrated;
      });
      const legacyActiveId = localStorage.getItem(LS_ACTIVE_LEGACY);
      const activeId = projects[legacyActiveId] ? legacyActiveId : Object.keys(projects)[0] || null;
      persistProjects(projects);
      if (activeId) persistActive(activeId);
      return { projects, activeId };
    }
    return { projects: {}, activeId: null };
  } catch {
    return { projects: {}, activeId: null };
  }
}
function persistProjects(projects) {
  try { localStorage.setItem(LS_PROJECTS, JSON.stringify(projects)); } catch { /* stockage indisponible, tant pis */ }
}
function persistActive(id) {
  try { localStorage.setItem(LS_ACTIVE, id); } catch { /* stockage indisponible, tant pis */ }
}

// ---------------------------------------------------------------------------
// Composant principal
// ---------------------------------------------------------------------------
// Champ numérique pour une dimension libre (décimales acceptées, au dixième de cm). Garde le texte tapé
// tant que le champ a le focus, pour pouvoir l'effacer et le retaper sans que la valeur saute.
function DimInput({ value, onCommit }) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  return (
    <input
      type="number" inputMode="decimal" step="any" min="1"
      value={focused ? text : value}
      onFocus={(ev) => { setText(String(value)); setFocused(true); ev.target.select(); }}
      onBlur={() => setFocused(false)}
      onClick={(ev) => ev.stopPropagation()}
      onChange={(ev) => {
        setText(ev.target.value);
        const n = parseFloat(ev.target.value);
        if (Number.isFinite(n) && n >= 1) onCommit(Math.round(n * 10) / 10);
      }}
    />
  );
}

export default function KitchenDesigner() {
  const [initData] = useState(() => {
    const { projects, activeId } = loadStore();
    const rawList = projects && typeof projects === "object" ? projects : {};
    let list = Object.fromEntries(Object.entries(rawList).map(([id, p]) => [id, { ...normalizeProject(p), id }]));
    let active = activeId && list[activeId] ? list[activeId] : null;
    if (!active) {
      const ids = Object.keys(list);
      if (ids.length > 0) {
        active = list[ids[0]];
      } else {
        active = makeBlankProject("Appartement");
        list = { ...list, [active.id]: active };
      }
    }
    persistProjects(list);
    persistActive(active.id);
    return { projects: list, project: active };
  });

  const [projects, setProjects] = useState(initData.projects);
  const [activeProjectId, setActiveProjectId] = useState(initData.project.id);
  const [rooms, setRooms] = useState(initData.project.rooms);
  const [items, setItems] = useState(initData.project.items);
  const [tiles, setTiles] = useState(initData.project.tiles || []);
  const [tileZone, setTileZone] = useState("floor");
  const [tileSel, setTileSel] = useState(null);
  const [brush, setBrush] = useState({ on: false, tileId: "" });
  const [tileView, setTileView] = useState("3d"); // "3d" | "plan"
  const [planZoom, setPlanZoom] = useState(1);
  const [lotMode, setLotMode] = useState(false); // plan 2D : sélection d'un lot de carreaux
  const [lot, setLot] = useState([]);
  const [selectAll, setSelectAll] = useState(0);
  const [autoPick, setAutoPick] = useState(null); // calepinage auto : ids cochés (null = tous les carreaux compatibles)
  const [autoStyle, setAutoStyle] = useState("all");
  const [autoSel, setAutoSel] = useState(null); // proposition appliquée (indice)
  const [planAuto, setPlanAuto] = useState(false); // plan de pose : outil « Auto »
  const [planFurn, setPlanFurn] = useState(true); // plan de pose : meubles des autres onglets en surbrillance
  const [planFull, setPlanFull] = useState(false); // plan de pose en plein écran (mobile)
  const [lotFrame, setLotFrame] = useState(() => !(window.matchMedia && window.matchMedia("(pointer: coarse)").matches)); // lot : cadre glissé (souris) ou simple toucher (tactile)
  const [auto, setAuto] = useState(null); // { L, props: [{ style, seed, assign }] }
  const [tileCells, setTileCells] = useState({});
  const [showFurniture, setShowFurniture] = useState(false);
  const tileFileRef = useRef(null);
  const tileCsvRef = useRef(null);
  const calepJsonRef = useRef(null);
  const [activeRoomId, setActiveRoomId] = useState(initData.project.rooms[0].id);
  const [selectedUid, setSelectedUid] = useState(null);
  const [selectedWallIndex, setSelectedWallIndex] = useState(null);
  const [wallEditIndex, setWallEditIndex] = useState(null);
  const [wallEditPos, setWallEditPos] = useState(null);
  const [mode, setMode] = useState("plan"); // "plan" (murs, ouvertures) | "meubles"
  const [catalogQuery, setCatalogQuery] = useState("");
  const [show3D, setShow3D] = useState(false);
  const [sun, setSun] = useState({ az: 55, el: 55 }); // lumière : orientation (° depuis le haut du plan, sens horaire) et hauteur (° au-dessus de l'horizon)
  const [importError, setImportError] = useState("");
  const [roomShape, setRoomShape] = useState({ kind: "rect", w: 400, d: 300, a: 150, b: 120, corner: "ne" });
  const [view, setView] = useState(null); // cadrage du plan 2D (viewBox, cm) — réglé à la main : boutons, molette, pincer, glisser le fond
  const [draw, setDraw] = useState(null); // tracé au clic : { pts, raw, shift, typed, tol, preview }
  const panRef = useRef(null);
  const pinchRef = useRef(null);
  const pointersRef = useRef(new Map());

  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const wrapRef = useRef(null);
  const three = useRef(null);
  const dragRef = useRef(null);
  const itemDragRef = useRef(null);
  const wallDragRef = useRef(null);
  const wallEditCancelRef = useRef(false);
  const fileInputRef = useRef(null);
  const saveTimeoutRef = useRef(null);

  const activeRoom = useMemo(() => rooms.find((r) => r.id === activeRoomId) || rooms[0], [rooms, activeRoomId]);
  const roomArea = useMemo(() => (activeRoom ? shoelaceAreaM2(activeRoom.vertices) : 0), [activeRoom]);
  const edges = useMemo(() => (activeRoom ? roomEdges(activeRoom.vertices) : []), [activeRoom]);

  const roomItems = useMemo(() => items.filter((it) => it.roomId === activeRoomId), [items, activeRoomId]);
  const roomItemsComputed = useMemo(() => roomItems.map((it) => computeItemGeometry(it, activeRoom?.height)).filter(Boolean), [roomItems, activeRoom?.height]);
  const floorMarks = useMemo(() => (activeRoom ? planMarks(roomItemsComputed, activeRoom, "floor", 0) : []), [roomItemsComputed, activeRoom]);
  const visibleItems = useMemo(() => roomItemsComputed.filter((it) => isPlanEntry(it.catalogEntry) === (mode === "plan")), [roomItemsComputed, mode]);

  const bounds = useMemo(() => {
    if (!activeRoom) return { minX: 0, minY: 0, w: 400, h: 400 };
    const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const p = 45;
    return { minX: minX - p, minY: minY - p, w: maxX - minX + 2 * p, h: maxY - minY + 2 * p };
  }, [activeRoom]);
  const centroid = useMemo(() => {
    if (!activeRoom) return { x: 0, y: 0 };
    return {
      x: activeRoom.vertices.reduce((s, v) => s + v.x, 0) / activeRoom.vertices.length,
      y: activeRoom.vertices.reduce((s, v) => s + v.y, 0) / activeRoom.vertices.length,
    };
  }, [activeRoom]);
  const polyPoints = activeRoom ? activeRoom.vertices.map((v) => `${v.x},${v.y}`).join(" ") : "";

  // --- vue 3D : montée/démontée uniquement quand affichée ---
  useEffect(() => {
    if (!show3D) return;
    const container = containerRef.current;
    if (!container) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef1f4);
    const camera = new THREE.PerspectiveCamera(45, (container.clientWidth || 4) / (container.clientHeight || 3), 0.05, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // rendu plus réaliste : tonalité neutre (couleurs des carreaux préservées) et éclairage d'ambiance
    // par une pièce virtuelle (lumière indirecte douce + reflets sur les surfaces brillantes)
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    MAX_ANISO = renderer.capabilities.getMaxAnisotropy() || 8;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = envTex;
    scene.environmentIntensity = 0.45;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b3a8, 0.25));
    const dir = new THREE.DirectionalLight(0xfff4e6, 1.6);
    dir.position.set(3, 5, 2);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048); dir.shadow.radius = 3;
    dir.shadow.bias = -0.0004; dir.shadow.normalBias = 0.02;
    scene.add(dir); scene.add(dir.target);

    const group = new THREE.Group();
    const roomGroup = new THREE.Group();
    const wallGroup = new THREE.Group();
    scene.add(group); scene.add(roomGroup); scene.add(wallGroup);

    const spherical = { radius: 6, theta: Math.PI / 4, phi: Math.PI / 3 };
    const target = new THREE.Vector3(2, 0.8, 1);
    const drag = { active: false, x: 0, y: 0 };
    const pointers = new Map();
    let pinchDist = null;

    function updateCamera() {
      camera.position.set(
        target.x + spherical.radius * Math.sin(spherical.phi) * Math.sin(spherical.theta),
        target.y + spherical.radius * Math.cos(spherical.phi),
        target.z + spherical.radius * Math.sin(spherical.phi) * Math.cos(spherical.theta)
      );
      camera.lookAt(target);
      renderer.render(scene, camera);
    }
    function onDown(e) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { drag.active = true; drag.x = e.clientX; drag.y = e.clientY; }
      else if (pointers.size === 2) {
        drag.active = false;
        const [p1, p2] = [...pointers.values()];
        pinchDist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      }
    }
    function onMove(e) {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (pinchDist != null && dist > 0) spherical.radius = Math.min(25, Math.max(1.5, spherical.radius * (pinchDist / dist)));
        pinchDist = dist;
        updateCamera();
        return;
      }
      if (!drag.active) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      spherical.theta -= dx * 0.006;
      spherical.phi = Math.min(Math.PI - 0.1, Math.max(0.15, spherical.phi - dy * 0.006));
      updateCamera();
    }
    function onUp(e) {
      pointers.delete(e.pointerId);
      pinchDist = null;
      if (pointers.size === 1) {
        const [remaining] = [...pointers.values()];
        drag.active = true; drag.x = remaining.x; drag.y = remaining.y;
      } else drag.active = false;
    }
    function onWheel(e) { e.preventDefault(); spherical.radius = Math.min(25, Math.max(1.5, spherical.radius * (1 + e.deltaY * 0.001))); updateCamera(); }
    function applySize(w, h) {
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      updateCamera();
    }
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applySize(entry.contentRect.width, entry.contentRect.height);
    });
    resizeObserver.observe(container);

    renderer.domElement.style.touchAction = "none";
    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    three.current = { scene, camera, renderer, group, roomGroup, wallGroup, dir, target, spherical, updateCamera };
    applySize(container.clientWidth, container.clientHeight);
    updateCamera();

    return () => {
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      resizeObserver.disconnect();
      envTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
      three.current = null;
    };
  }, [show3D]);

  // --- reconstruire la pièce (sol + murs) affichée en 3D ---
  useEffect(() => {
    const t = three.current;
    if (!t || !activeRoom) return;
    // anciens objets libérés seulement après création des nouveaux : three.js garde ainsi ses shaders compilés
    const oldRoom = [...t.roomGroup.children];
    t.roomGroup.clear();
    const hM = activeRoom.height / 100;
    const shapePts = activeRoom.vertices.map((v) => new THREE.Vector2(v.x / 100, -(v.y / 100)));
    const shape = new THREE.Shape(shapePts);
    const floorGeo = new THREE.ShapeGeometry(shape);
    floorGeo.rotateX(-Math.PI / 2);
    const floorCfg = activeRoom.floor || DEFAULT_FLOOR;
    const floorTexture = buildFloorTexture(floorCfg);
    const floorZone = activeRoom.tiling?.floor, floorCell = tileCells.floor;
    const floorMat = floorZone && floorCell
      ? makeTileMaterial(floorCell, floorZone, true)
      : floorTexture
        ? new THREE.MeshStandardMaterial({ map: floorTexture, roughness: 0.8, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ color: floorCfg.color || DEFAULT_FLOOR.color, roughness: 0.8, side: THREE.DoubleSide });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    floorMesh.userData.zone = "floor";
    t.roomGroup.add(floorMesh);

    const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const fitKey = activeRoom.id + JSON.stringify(activeRoom.vertices) + activeRoom.height;
    if (t.fitKey !== fitKey) { // cadrage de la caméra seulement quand la pièce change (pas à chaque réglage de couleur ou de carrelage)
      t.target.set((minX + maxX) / 2 / 100, hM / 3, (minY + maxY) / 2 / 100);
      t.spherical.radius = Math.max(maxX - minX, maxY - minY, 100) / 100 * 1.6 + 1;
      t.fitKey = fitKey;
    }
    // lumière et ombres cadrées sur la pièce
    const cx = (minX + maxX) / 200, cz = (minY + maxY) / 200, span = Math.hypot(maxX - minX, maxY - minY) / 100;
    t.dir.target.position.set(cx, 0, cz);
    const sc = t.dir.shadow.camera;
    sc.left = -span * 0.7; sc.right = span * 0.7; sc.top = span * 0.7; sc.bottom = -span * 0.7;
    sc.near = 0.1; sc.far = span * 4 + hM * 2;
    sc.updateProjectionMatrix();
    t.updateCamera();
    disposeObjects(oldRoom);
  }, [activeRoom, show3D, tileCells]);

  // --- carrelage : textures périodiques par surface (sol, murs) de la pièce active ---
  const shownCellsRef = useRef({});
  const plan2D = mode === "carrelage" && tileView === "plan";
  useEffect(() => {
    // Plan de pose 2D affiché : la vue 3D est cachée, inutile de recalculer (et d'envoyer à la carte graphique) ses textures à chaque clic.
    // Elles sont reconstruites au retour en 3D.
    if (plan2D) return;
    let cancelled = false;
    (async () => {
      const byId = Object.fromEntries(tiles.map((x) => [x.id, x])), out = {};
      const zones = [["floor", activeRoom?.tiling?.floor], ...Object.entries(activeRoom?.tiling?.walls || {}).map(([i, c]) => ["w" + i, c])];
      for (const [key, cfg] of zones) {
        const tile = cfg && byId[cfg.tileId];
        if (!tile) continue;
        if (hasExceptions(cfg) || cfg.pattern === "herring") { // bâtons rompus : pas de cellule rectangulaire périodique simple
          let pts, base;
          if (key === "floor") { pts = activeRoom.vertices.map((v) => [v.x, -v.y]); base = activeRoom.floor?.color || DEFAULT_FLOOR.color; }
          else {
            const w = wallInfo(activeRoom, Number(key.slice(1)));
            if (!w) continue;
            const lim = Math.max(1, Math.min(activeRoom.height, cfg.height ?? activeRoom.height));
            pts = [[0, 0], [w.L, 0], [w.L, lim], [0, lim]]; base = activeRoom.wallColor || DEFAULT_WALL;
          }
          out[key] = await buildZoneTexture(cfg, byId, pts, key === "floor", base);
        } else out[key] = await buildTileCell(tile, cfg.tile2Id ? byId[cfg.tile2Id] : null, cfg);
      }
      if (cancelled) return;
      pruneTileCache(new Set([...Object.values(out), ...Object.values(shownCellsRef.current)]));
      shownCellsRef.current = out;
      setTileCells(out);
    })();
    return () => { cancelled = true; };
  }, [activeRoom?.tiling, tiles, activeRoom?.id, activeRoom?.wallColor, activeRoom?.floor?.color, plan2D]);

  useEffect(() => { setLot([]); }, [tileZone, activeRoomId]);
  useEffect(() => { setAuto(null); }, [activeRoomId]);
  // --- carrelage : calepinage automatique du sol avec les carreaux cochés (même taille et même joint que le carreau de base) ---
  function proposeAuto() {
    const pool = autoEligible.filter((x) => autoSet.has(x.id));
    if (!activeRoom || !autoBase || !pool.length) return;
    const L = autoFloorLayout(activeRoom, autoBase);
    if (!L) { setImportError("Sol trop grand ou vide pour le calepinage automatique."); return; }
    const square = Math.abs(autoBase.w - autoBase.h) < 0.01, P = pool.map((x) => x.id), props = [], seen = new Set();
    const styles = autoStyle === "all" ? AUTO_STYLES.map((s) => s[0]).sort(() => Math.random() - 0.5) : [autoStyle];
    for (let n = 0, tries = 0; props.length < 6 && tries < 60; tries++) {
      const style = styles[n++ % styles.length], seed = Math.floor(Math.random() * 1e9), assign = autoGen(style, seed, L, P, square), sig = assign.map((a) => (a ? a.id + a.r : "x")).join("|");
      if (seen.has(sig)) continue;
      seen.add(sig); props.push({ style, seed, assign });
    }
    setImportError(""); setAutoSel(null); setAuto({ L, props });
  }
  function applyAuto(i) {
    const cfg = zoneCfgOf(activeRoom, "floor"), p = auto && auto.props[i];
    if (!cfg || !p) return;
    const z = autoToZone(auto.L, p.assign);
    setAutoSel(i);
    writeZone("floor", { ...cfg, tileId: z.baseId, tile2Id: null, pattern: "grid", rotation: 0, offX: auto.L.offX, offY: auto.L.offY, rand90: false, overrides: z.overrides, rots: z.rots });
  }
  // --- carrelage : actions sur un lot de carreaux sélectionné dans le plan 2D ---
  function onLot(keys, how) {
    setLot((cur) => (how === "toggle" ? (cur.includes(keys[0]) ? cur.filter((k) => k !== keys[0]) : [...cur, keys[0]]) : how ? [...new Set([...cur, ...keys])] : keys));
  }
  function lotRotate(mode, v) { // mode "abs" : orientation finale précise (0-3 quarts de tour) ; "rel" : ajoute v quarts de tour
    const cfg = activeRoom && zoneCfgOf(activeRoom, tileZone), tile = cfg && tileById[cfg.tileId];
    if (!tile || !lot.length) return;
    const canRot = !!cfg.rand90 && Math.abs(tile.w - tile.h) < 0.01, rots = { ...(cfg.rots || {}) };
    lot.forEach((k) => {
      const [c, r] = k.split(",").map(Number), rnd = canRot ? Math.floor(hash2(c, r, 2) * 4) : 0, cur = rots[k] || 0;
      const nv = (((mode === "abs" ? v - rnd : cur + v) % 4) + 4) % 4;
      if (nv) rots[k] = nv; else delete rots[k];
    });
    writeZone(tileZone, { ...cfg, rots });
  }
  function lotApplyTile() {
    const cfg = activeRoom && zoneCfgOf(activeRoom, tileZone);
    if (!cfg || !lot.length || !brush.tileId || brush.tileId === "rot") return;
    const ov = { ...(cfg.overrides || {}) }, rots = { ...(cfg.rots || {}) };
    lot.forEach((k) => {
      if (brush.tileId === "base") { delete ov[k]; delete rots[k]; }
      else if (brush.tileId === cfg.tileId) delete ov[k];
      else ov[k] = brush.tileId;
    });
    writeZone(tileZone, { ...cfg, overrides: ov, rots });
  }
  // --- carrelage : applique le pinceau (carreau, vide, gomme ou rotation 90°) à la case (c, r) d'une surface ---
  function applyBrush(key, c, r) {
    const cfg = activeRoom && zoneCfgOf(activeRoom, key);
    if (!cfg || !brush.on || !brush.tileId) return;
    const k = c + "," + r, ov = { ...(cfg.overrides || {}) }, rots = { ...(cfg.rots || {}) };
    if (brush.tileId === "rot") { const v = ((rots[k] || 0) + 1) % 4; if (v) rots[k] = v; else delete rots[k]; }
    else if (brush.tileId === "base") { delete ov[k]; delete rots[k]; }
    else if (brush.tileId === cfg.tileId) delete ov[k];
    else ov[k] = brush.tileId;
    writeZone(key, { ...cfg, overrides: ov, rots });
  }
  // --- carrelage : pinceau, un clic sur un carreau dans la 3D lui affecte le carreau choisi ---
  useEffect(() => {
    const t = three.current;
    if (!t || mode !== "carrelage" || !brush.on || !brush.tileId || !activeRoom) return;
    const el = t.renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down = null; return; }
      down = null;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, t.camera);
      const hit = ray.intersectObjects([...t.roomGroup.children, ...t.wallGroup.children], false).find((h) => h.object.userData.zone && h.uv);
      if (!hit) return;
      const key = hit.object.userData.zone, cfg = zoneCfgOf(activeRoom, key), tile = cfg && tileById[cfg.tileId];
      if (!tile) return;
      const f = zoneFrame(cfg, key === "floor"), [c, rw] = patternSlot(cfg, tile, toPattern(f, hit.uv.x * 100, hit.uv.y * 100));
      setTileZone(key); applyBrush(key, c, rw);
    };
    el.addEventListener("pointerdown", onDown); el.addEventListener("pointerup", onUp);
    return () => { el.removeEventListener("pointerdown", onDown); el.removeEventListener("pointerup", onUp); };
  });

  // --- direction de la lumière (orientation + hauteur) ---
  useEffect(() => {
    const t = three.current;
    if (!t || !activeRoom) return;
    const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 200, cz = (Math.min(...ys) + Math.max(...ys)) / 200;
    const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 100;
    const az = (sun.az * Math.PI) / 180, el = (Math.max(5, Math.min(90, sun.el)) * Math.PI) / 180, dist = span * 1.2 + activeRoom.height / 100;
    t.dir.position.set(cx + Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, cz - Math.cos(az) * Math.cos(el) * dist);
    t.updateCamera();
  }, [sun, activeRoom, show3D]);

  // --- murs 3D : pleins, colorés, vus de l'intérieur, percés aux portes et fenêtres ---
  useEffect(() => {
    const t = three.current;
    if (!t || !activeRoom) return;
    const oldWalls = [...t.wallGroup.children];
    t.wallGroup.clear();
    const openings = roomItemsComputed.filter((it) => isWallOpening(it.catalogEntry));
    const zones = {};
    Object.entries(activeRoom.tiling?.walls || {}).forEach(([i, cfg]) => {
      const cell = tileCells["w" + i];
      if (cfg && cell) zones[i] = { cfg, mat: makeTileMaterial(cell, cfg, false) };
    });
    buildWallMeshes(activeRoom, openings, activeRoom.wallColor || DEFAULT_WALL, zones, mode !== "carrelage").forEach((m) => t.wallGroup.add(m));
    t.updateCamera();
    disposeObjects(oldWalls);
  }, [activeRoom, roomItemsComputed, show3D, tileCells, mode]);

  // --- la sélection/édition de mur ne concerne que la pièce affichée ---
  useEffect(() => { setSelectedWallIndex(null); setWallEditIndex(null); }, [activeRoomId]);

  // --- position écran du champ d'édition de longueur (recalculée hors rendu,
  // une fois le DOM à jour, pour ne pas lire les refs pendant le rendu) ---
  useEffect(() => {
    if (wallEditIndex == null) { setWallEditPos(null); return; }
    const w = edges[wallEditIndex];
    const wrapEl = wrapRef.current;
    if (!w || !wrapEl) { setWallEditPos(null); return; }
    const midX = (w.A.x + w.B.x) / 2, midY = (w.A.y + w.B.y) / 2;
    const screenPt = svgPointToScreen({ x: midX + w.normal.x * 14, y: midY + w.normal.y * 14 });
    const wrapRect = wrapEl.getBoundingClientRect();
    setWallEditPos(screenPt ? { left: screenPt.x - wrapRect.left, top: screenPt.y - wrapRect.top } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallEditIndex, edges, view]);

  // --- cadrage du plan 2D : plus de recadrage automatique pendant l'édition ;
  // on cadre la pièce seulement à son ouverture (ou via « Ajuster »), ensuite le zoom est libre ---
  const viewBox = view || { x: bounds.minX, y: bounds.minY, w: bounds.w, h: bounds.h, ref: bounds.w };
  function fitView() { setView({ x: bounds.minX, y: bounds.minY, w: bounds.w, h: bounds.h, ref: bounds.w }); }
  useEffect(() => {
    fitView();
    setDraw(null);
    if (activeRoom) {
      const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y);
      setRoomShape((s) => ({ ...s, w: Math.round(Math.max(...xs) - Math.min(...xs)), d: Math.round(Math.max(...ys) - Math.min(...ys)) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomId, activeProjectId]);
  // repère écran du SVG (preserveAspectRatio « meet », centré) pour un cadrage v donné
  function viewMetrics(v) {
    const r = svgRef.current.getBoundingClientRect();
    const s = Math.min(r.width / v.w, r.height / v.h) || 1;
    return { s, ox: r.left + (r.width - v.w * s) / 2, oy: r.top + (r.height - v.h * s) / 2 };
  }
  function clientToView(cx, cy, v) { const m = viewMetrics(v); return { x: v.x + (cx - m.ox) / m.s, y: v.y + (cy - m.oy) / m.s }; }
  function scaleView(v, f, p) {
    const w = Math.min(20000, Math.max(40, v.w * f)); f = w / v.w;
    return { ...v, x: p.x - (p.x - v.x) * f, y: p.y - (p.y - v.y) * f, w, h: v.h * f };
  }
  function zoomBy(f, cx, cy) {
    setView((v) => { if (!v || !svgRef.current) return v; return scaleView(v, f, cx == null ? { x: v.x + v.w / 2, y: v.y + v.h / 2 } : clientToView(cx, cy, v)); });
  }
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e) => { e.preventDefault(); zoomByRef.current(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004), e.clientX, e.clientY); };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  // --- fond du plan : glisser = déplacer la vue, deux doigts = zoom, simple clic = désélection (ou point du tracé) ---
  function onPlanDown(e) {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, view: viewBox, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      panRef.current = null;
      return;
    }
    panRef.current = { cx: e.clientX, cy: e.clientY, view: viewBox, moved: false, button: e.button };
    if (!draw) { setSelectedUid(null); setSelectedWallIndex(null); setWallEditIndex(null); }
  }
  function onPlanMove(e) {
    const tracked = pointersRef.current.has(e.pointerId);
    if (tracked) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pr = pinchRef.current;
    if (pr && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      setView(scaleView(pr.view, pr.dist / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), clientToView(pr.mid.x, pr.mid.y, pr.view)));
      return;
    }
    const pn = tracked ? panRef.current : null;
    if (pn) {
      const dx = e.clientX - pn.cx, dy = e.clientY - pn.cy;
      if (pn.moved || Math.hypot(dx, dy) >= 5) {
        pn.moved = true;
        const s = viewMetrics(pn.view).s;
        setView({ ...pn.view, x: pn.view.x - dx / s, y: pn.view.y - dy / s });
        return;
      }
    }
    if (draw) setDraw((d) => d && withPreview({ ...d, raw: clientToView(e.clientX, e.clientY, viewBox), shift: e.shiftKey, tol: 12 / viewMetrics(viewBox).s }));
  }
  function onPlanUp(e) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const pn = panRef.current;
    panRef.current = null;
    if (pn && !pn.moved && pn.button === 0 && draw) {
      const d = withPreview({ ...draw, raw: clientToView(e.clientX, e.clientY, viewBox), shift: e.shiftKey, tol: 12 / viewMetrics(viewBox).s });
      drawAddPoint(d);
    }
  }

  // --- tracé d'une pièce au clic : angles droits par défaut (Maj = libre), pas de 5 cm,
  // alignement sur le 1er point, longueur tapée au clavier, fermeture sur le 1er point ---
  function withPreview(d) {
    if (!d.raw) return { ...d, preview: null };
    const pts = d.pts, first = pts[0], last = pts[pts.length - 1], tol = d.tol || 10;
    if (pts.length >= 3 && !d.typed && Math.hypot(d.raw.x - first.x, d.raw.y - first.y) < tol) return { ...d, preview: { ...first, close: true } };
    let p = { x: Math.round(d.raw.x / 5) * 5, y: Math.round(d.raw.y / 5) * 5 };
    if (last) {
      let horiz = Math.abs(p.x - last.x) >= Math.abs(p.y - last.y);
      if (!d.shift) {
        if (horiz) { p.y = last.y; if (pts.length >= 2 && Math.abs(p.x - first.x) < tol) p.x = first.x; }
        else { p.x = last.x; if (pts.length >= 2 && Math.abs(p.y - first.y) < tol) p.y = first.y; }
      }
      const len = Number(d.typed);
      if (d.typed && len > 0) {
        const dx = p.x - last.x, dy = p.y - last.y, n = Math.hypot(dx, dy);
        p = n > 0 ? { x: Math.round(last.x + (dx / n) * len), y: Math.round(last.y + (dy / n) * len) } : { x: last.x + len, y: last.y };
      }
    }
    if (pts.length >= 3 && p.x === first.x && p.y === first.y) p = { ...p, close: true };
    return { ...d, preview: p };
  }
  function drawAddPoint(d) {
    const p = d.preview;
    if (!p) return;
    if (p.close) { finishDraw(d.pts); return; }
    const last = d.pts[d.pts.length - 1];
    if (last && last.x === p.x && last.y === p.y) return;
    setDraw(withPreview({ ...d, pts: [...d.pts, { x: p.x, y: p.y }], typed: "" }));
  }
  function finishDraw(pts) {
    if (pts.length < 3) return;
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId ? r : { ...r, vertices: orientRoom(pts.map((q) => ({ x: q.x, y: q.y }))) })));
    setDraw(null);
  }
  function startDraw() { setSelectedUid(null); setSelectedWallIndex(null); setWallEditIndex(null); setDraw({ pts: [], raw: null, shift: false, typed: "", tol: 10, preview: null }); }
  const drawRef = useRef(null);
  drawRef.current = { draw, withPreview, drawAddPoint, finishDraw };
  useEffect(() => {
    if (!draw) return;
    const onKey = (e) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, select, textarea")) return;
      const { draw: d, withPreview: wp, drawAddPoint: add, finishDraw: fin } = drawRef.current;
      if (!d) return;
      if (e.key === "Escape") setDraw(null);
      else if (e.key === "Enter") { if (d.typed) add(d); else fin(d.pts); }
      else if (e.key === "Backspace") setDraw(wp(d.typed ? { ...d, typed: d.typed.slice(0, -1) } : { ...d, pts: d.pts.slice(0, -1) }));
      else if (/^[0-9]$/.test(e.key) && d.pts.length) setDraw(wp({ ...d, typed: (d.typed + e.key).slice(0, 5) }));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [!!draw]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyRoomShape() {
    if (!activeRoom) return;
    const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y);
    const verts = orientRoom(shapeVertices(roomShape, Math.min(...xs), Math.min(...ys)));
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId ? r : { ...r, vertices: verts })));
    setDraw(null);
  }

  // --- reconstruire les objets 3D de la pièce active ---
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.group.traverse((c) => { c.geometry?.dispose(); c.material?.dispose(); });
    t.group.clear();
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x2f3844 });
    roomItemsComputed.filter((it) => !(mode === "carrelage" && !showFurniture && !isPlanEntry(it.catalogEntry))).forEach((item) => {
      const holder = new THREE.Group();
      holder.rotation.y = item.angleRad;
      holder.position.set(item.centerX / 100, item.catalogEntry.yOffset / 100, item.centerY / 100);
      itemBoxes(item, roomItemsComputed).forEach((b) => {
        const glass = b.alpha != null;
        const mesh = new THREE.Mesh(
          b.cyl ? new THREE.CylinderGeometry(b.w / 200, b.w / 200, b.h / 100, 48).scale(1, 1, b.d / b.w) : new THREE.BoxGeometry(b.w / 100, b.h / 100, b.d / 100),
          new THREE.MeshStandardMaterial({ color: b.color, roughness: glass ? 0.2 : 0.8, metalness: 0.05, transparent: glass, opacity: glass ? b.alpha : 1, depthWrite: !glass }),
        );
        mesh.position.set(b.x / 100, (b.y + b.h / 2) / 100, b.z / 100);
        mesh.castShadow = !glass; mesh.receiveShadow = true;
        if (mode !== "carrelage" && Math.min(b.w, b.h, b.d) >= 0.5) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, b.cyl ? 30 : 1), edgeMat));
        holder.add(mesh);
      });
      t.group.add(holder);
    });
    t.updateCamera();
  }, [roomItemsComputed, show3D, mode, showFurniture]);

  // --- édition du polygone de la pièce active ---
  function clientToSvgPoint(e) {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }
  // --- inverse de clientToSvgPoint : point du repère pièce (cm) -> pixels écran,
  // utilisé pour positionner le champ d'édition de longueur au-dessus du SVG ---
  function svgPointToScreen(pt) {
    const svg = svgRef.current;
    if (!svg || !pt) return null;
    const spt = svg.createSVGPoint();
    spt.x = pt.x; spt.y = pt.y;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    return spt.matrixTransform(ctm);
  }
  function onVertexDown(i, e) {
    e.stopPropagation(); e.preventDefault();
    dragRef.current = i;
    window.addEventListener("pointermove", onVertexMove);
    window.addEventListener("pointerup", onVertexUp);
  }
  function onVertexMove(e) {
    if (dragRef.current == null) return;
    const p = clientToSvgPoint(e);
    if (!p) return;
    const snapped = { x: Math.round(p.x / 5) * 5, y: Math.round(p.y / 5) * 5 };
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId ? r : { ...r, vertices: r.vertices.map((v, idx) => (idx === dragRef.current ? snapped : v)) })));
  }
  function onVertexUp() {
    dragRef.current = null;
    window.removeEventListener("pointermove", onVertexMove);
    window.removeEventListener("pointerup", onVertexUp);
  }
  function addVertex() {
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId ? r : { ...r, vertices: [...r.vertices, { x: r.vertices[r.vertices.length - 1].x + 40, y: r.vertices[r.vertices.length - 1].y }] })));
  }
  function removeVertex(i) {
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId || r.vertices.length <= 3 ? r : { ...r, vertices: r.vertices.filter((_, idx) => idx !== i) })));
  }
  function updateVertex(i, axis, val) {
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId ? r : { ...r, vertices: r.vertices.map((v, idx) => (idx === i ? { ...v, [axis]: val } : v)) })));
  }
  function updateRoomHeight(val) {
    setRooms((rs) => rs.map((r) => (r.id === activeRoomId ? { ...r, height: val } : r)));
  }
  function updateRoomWallColor(color) {
    setRooms((rs) => rs.map((r) => (r.id === activeRoomId ? { ...r, wallColor: color } : r)));
  }
  function updateRoomFloor(patch) {
    setRooms((rs) => rs.map((r) => (r.id === activeRoomId ? { ...r, floor: { ...(r.floor || DEFAULT_FLOOR), ...patch } } : r)));
  }

  // --- murs (segments du polygone) : clic = édition directe de la longueur,
  // glisser = déplace le mur entier perpendiculairement (pousse/tire la pièce) ---
  function onWallDown(i, e) {
    e.stopPropagation(); e.preventDefault();
    if (!activeRoom) return;
    const p = clientToSvgPoint(e);
    if (!p) return;
    wallDragRef.current = { index: i, pointerStart: p, startVerts: activeRoom.vertices.map((v) => ({ ...v })), moved: false };
    setSelectedWallIndex(i);
    setWallEditIndex(null);
    window.addEventListener("pointermove", onWallMove);
    window.addEventListener("pointerup", onWallUp);
  }
  function onWallMove(e) {
    const d = wallDragRef.current;
    if (!d) return;
    const p = clientToSvgPoint(e);
    if (!p) return;
    const dx = p.x - d.pointerStart.x, dy = p.y - d.pointerStart.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return; // tolérance avant de considérer que c'est un glisser
    d.moved = true;
    const wall = roomEdges(d.startVerts)[d.index];
    const dist = dx * wall.normal.x + dy * wall.normal.y;
    const snapped = Math.round(dist / 5) * 5;
    const iA = d.index, iB = (d.index + 1) % d.startVerts.length;
    const move = (v, idx) => (idx === iA || idx === iB ? { x: v.x + wall.normal.x * snapped, y: v.y + wall.normal.y * snapped } : v);
    setRooms((rs) => rs.map((r) => (r.id !== activeRoomId ? r : { ...r, vertices: d.startVerts.map(move) })));
  }
  function onWallUp() {
    const d = wallDragRef.current;
    wallDragRef.current = null;
    window.removeEventListener("pointermove", onWallMove);
    window.removeEventListener("pointerup", onWallUp);
    if (d && !d.moved) setWallEditIndex(d.index); // simple clic (pas de glisser) -> édition de la longueur
  }
  function updateWallLength(i, newLenCm) {
    setRooms((rs) => rs.map((r) => {
      if (r.id !== activeRoomId) return r;
      const verts = r.vertices;
      const iA = i, iB = (i + 1) % verts.length;
      const A = verts[iA], B = verts[iB];
      const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
      const ux = (B.x - A.x) / len, uy = (B.y - A.y) / len;
      const newB = { x: A.x + ux * newLenCm, y: A.y + uy * newLenCm };
      return { ...r, vertices: verts.map((v, idx) => (idx === iB ? newB : v)) };
    }));
  }
  function commitWallEdit(i, rawValue) {
    const n = Math.round(Number(rawValue));
    if (Number.isFinite(n) && n > 0) updateWallLength(i, n);
    setWallEditIndex(null);
  }

  // --- gestion des pièces ---
  function addRoom() {
    const name = window.prompt("Nom de la nouvelle pièce", `Pièce ${rooms.length + 1}`) || `Pièce ${rooms.length + 1}`;
    const r = { id: uid(), name, vertices: shapeVertices({ kind: "rect", w: 400, d: 300 }), height: 240, floor: { ...DEFAULT_FLOOR } };
    setRooms((rs) => [...rs, r]);
    setActiveRoomId(r.id);
  }
  function renameRoom() {
    if (!activeRoom) return;
    const name = window.prompt("Renommer la pièce", activeRoom.name);
    if (!name) return;
    setRooms((rs) => rs.map((r) => (r.id === activeRoomId ? { ...r, name } : r)));
  }
  function deleteRoom() {
    if (rooms.length <= 1) return;
    if (!window.confirm(`Supprimer "${activeRoom.name}" et tous ses objets ? Cette action est irréversible.`)) return;
    const remaining = rooms.filter((r) => r.id !== activeRoomId);
    setRooms(remaining);
    setItems((its) => its.filter((it) => it.roomId !== activeRoomId));
    setActiveRoomId(remaining[0].id);
  }

  // --- gestion des objets (tout est libre : x, y, angle) ---
  function addItem(catalogId) {
    const entry = catalogById[catalogId];
    if (!entry || !activeRoom) return;
    const id = uid();
    setItems((its) => [...its, { uid: id, catalogId, roomId: activeRoomId, x: centroid.x, y: centroid.y, width: entry.defaultWidth, depth: entry.defaultDepth, angleDeg: 0, radii: [0, 0, 0, 0] }]);
    setSelectedUid(id);
  }
  function updateItem(id, patch) { setItems((its) => its.map((it) => (it.uid === id ? { ...it, ...patch } : it))); }
  function updateItemWidth(id, w) {
    setItems((its) => its.map((it) => {
      if (it.uid !== id) return it;
      return { ...it, width: Math.max(1, w) }; // dimension libre (pas de plage ni de pas imposés)
    }));
  }
  function updateItemDepth(id, d) {
    setItems((its) => its.map((it) => {
      if (it.uid !== id) return it;
      return { ...it, depth: Math.max(1, d) };
    }));
  }
  function updateItemRadius(id, idx, val) {
    setItems((its) => its.map((it) => {
      if (it.uid !== id) return it;
      const radii = [...(it.radii || [0, 0, 0, 0])];
      radii[idx] = Math.max(0, Number(val) || 0);
      return { ...it, radii };
    }));
  }
  function duplicateItem(id) {
    setItems((its) => {
      const src = its.find((it) => it.uid === id);
      if (!src) return its;
      return [...its, { ...src, uid: uid(), x: src.x + 30, y: src.y + 30 }];
    });
  }
  function removeItem(id) { setItems((its) => its.filter((it) => it.uid !== id)); if (selectedUid === id) setSelectedUid(null); }
  function reassignRoom(id, newRoomId) { setItems((its) => its.map((it) => (it.uid === id ? { ...it, roomId: newRoomId } : it))); }

  // --- glisser un objet librement (x et y) ---
  function onItemDown(item, e) {
    e.stopPropagation(); e.preventDefault();
    setSelectedUid(item.uid);
    const p = clientToSvgPoint(e);
    itemDragRef.current = { uid: item.uid, startX: item.x, startY: item.y, pointerStart: p };
    window.addEventListener("pointermove", onItemMove);
    window.addEventListener("pointerup", onItemUp);
  }
  function onItemMove(e) {
    const d = itemDragRef.current;
    if (!d) return;
    const p = clientToSvgPoint(e);
    if (!p) return;
    const dx = p.x - d.pointerStart.x, dy = p.y - d.pointerStart.y;
    updateItem(d.uid, { x: Math.round((d.startX + dx) / 5) * 5, y: Math.round((d.startY + dy) / 5) * 5 });
  }
  function onItemUp() {
    itemDragRef.current = null;
    window.removeEventListener("pointermove", onItemMove);
    window.removeEventListener("pointerup", onItemUp);
  }

  function resetAll() {
    const blank = makeBlankProject(projects[activeProjectId]?.name || "Appartement");
    setRooms(blank.rooms); setItems(blank.items);
    setActiveRoomId(blank.rooms[0].id); setSelectedUid(null);
  }

  // --- sauvegarde automatique locale (anti-rebond) du projet actif ---
  useEffect(() => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      setProjects((prev) => {
        const existing = prev[activeProjectId];
        if (!existing) return prev;
        const updated = { ...prev, [activeProjectId]: { ...existing, rooms, items, tiles, savedAt: new Date().toISOString() } };
        persistProjects(updated);
        return updated;
      });
    }, 500);
    return () => clearTimeout(saveTimeoutRef.current);
  }, [rooms, items, tiles, activeProjectId]);

  // --- gestion multi-projets ---
  function loadProjectState(raw) {
    const p = normalizeProject(raw);
    setRooms(p.rooms); setItems(p.items); setTiles(p.tiles || []);
    setActiveRoomId(p.rooms[0].id); setSelectedUid(null); setTileZone("floor"); setTileSel(null);
  }
  function switchProject(id) {
    const p = projects[id];
    if (!p || id === activeProjectId) return;
    setActiveProjectId(id);
    loadProjectState(p);
    persistActive(id);
  }
  function createNewProject() {
    const suggested = `Appartement ${Object.keys(projects).length + 1}`;
    const name = window.prompt("Nom du nouveau projet", suggested) || suggested;
    const p = makeBlankProject(name);
    const updated = { ...projects, [p.id]: p };
    setProjects(updated);
    persistProjects(updated);
    setActiveProjectId(p.id);
    loadProjectState(p);
    persistActive(p.id);
  }
  function renameActiveProject() {
    const current = projects[activeProjectId];
    const name = window.prompt("Renommer le projet", current?.name || "");
    if (!name) return;
    setProjects((prev) => {
      const updated = { ...prev, [activeProjectId]: { ...prev[activeProjectId], name } };
      persistProjects(updated);
      return updated;
    });
  }
  function deleteActiveProject() {
    const ids = Object.keys(projects);
    if (ids.length <= 1) return;
    if (!window.confirm(`Supprimer "${projects[activeProjectId]?.name}" ? Cette action est irréversible.`)) return;
    const updated = { ...projects };
    delete updated[activeProjectId];
    setProjects(updated);
    persistProjects(updated);
    const nextId = Object.keys(updated)[0];
    setActiveProjectId(nextId);
    loadProjectState(updated[nextId]);
    persistActive(nextId);
  }

  // --- export / import du projet complet ---
  function handleExportProject() {
    exportProjectJSON({ name: projects[activeProjectId]?.name, rooms, items, tiles });
  }
  function triggerImport() { setImportError(""); fileInputRef.current?.click(); }
  function handleImportFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const normalized = normalizeProject(data);
        if (!normalized.rooms.length) throw new Error("bad-project");
        const suggested = data.name || file.name.replace(/\.json$/i, "") || "Projet importé";
        const name = window.prompt("Nom du projet importé", suggested) || suggested;
        const p = { ...normalized, id: uid(), name, savedAt: new Date().toISOString() };
        const updated = { ...projects, [p.id]: p };
        setProjects(updated);
        persistProjects(updated);
        setActiveProjectId(p.id);
        loadProjectState(p);
        persistActive(p.id);
        setImportError("");
      } catch (err) {
        setImportError("Fichier illisible : ce n'est pas un projet Atelier Cuisine valide.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  // --- étapes : "plan" = murs, portes, fenêtres, réseaux ; "meubles" = tout le reste ---
  function switchMode(m) {
    setMode(m);
    if (m === "3d" || m === "carrelage") setShow3D(true);
    setSelectedUid(null); setSelectedWallIndex(null); setWallEditIndex(null);
  }
  // Image de la vue 3D telle qu'affichée (caméra courante) : rendu puis lecture immédiate du canvas.
  function exportView3DPNG() {
    const t = three.current;
    if (!t) return;
    t.renderer.render(t.scene, t.camera);
    t.renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `vue3d_${timestamp()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
  }
  // --- carrelage : catalogue, réglages par surface, vues ---
  const zoneKeys = activeRoom ? [{ key: "floor", label: "Sol" }].concat(activeRoom.vertices.map((_, i) => ({ key: "w" + i, label: `Mur ${i + 1}`, i }))).filter((z) => z.i == null || wallInfo(activeRoom, z.i)) : [];
  const zoneCfg = activeRoom ? zoneCfgOf(activeRoom, tileZone) : null;
  const tileById = Object.fromEntries(tiles.map((x) => [x.id, x]));
  const autoBase = activeRoom && zoneCfgOf(activeRoom, "floor") ? tileById[zoneCfgOf(activeRoom, "floor").tileId] : null;
  const autoEligible = autoBase ? tiles.filter((x) => sameTileDims(x, autoBase, 0)) : [];
  const autoSet = new Set(autoPick || autoEligible.map((x) => x.id));
  const autoOn = planAuto && tileZone === "floor";
  function writeZone(key, cfg) {
    setRooms((rs) => rs.map((r) => {
      if (r.id !== activeRoomId) return r;
      const tl = r.tiling || {};
      if (key === "floor") { const { floor: _f, ...rest } = tl; return { ...r, tiling: cfg ? { ...rest, floor: cfg } : rest }; }
      const walls = { ...(tl.walls || {}) };
      if (cfg) walls[key.slice(1)] = cfg; else delete walls[key.slice(1)];
      return { ...r, tiling: { ...tl, walls } };
    }));
  }
  function patchZone(key, patch) {
    const cur = zoneCfgOf(activeRoom, key);
    if (!cur && !patch.tileId) return;
    writeZone(key, { ...(cur || defaultZoneCfg(patch.tileId, activeRoom.height)), ...patch });
  }
  function applyToAllWalls() {
    if (!zoneCfg || tileZone === "floor") return;
    setRooms((rs) => rs.map((r) => {
      if (r.id !== activeRoomId) return r;
      const walls = {};
      r.vertices.forEach((_, i) => { if (wallInfo(r, i)) walls[i] = { ...zoneCfg }; });
      return { ...r, tiling: { ...(r.tiling || {}), walls } };
    }));
  }
  function addTile(partial) {
    const t = { id: uid(), name: "Nouveau carreau", w: 30, h: 30, joint: 3, color: "#b9b6b0", finish: "mat", image: null, ...partial };
    setTiles((ts) => [...ts, t]); setTileSel(t.id);
    return t;
  }
  function updateTile(id, patch) { setTiles((ts) => ts.map((x) => (x.id === id ? { ...x, ...patch } : x))); }
  function removeTile(id) {
    setTiles((ts) => ts.filter((x) => x.id !== id));
    setRooms((rs) => rs.map((r) => {
      if (!r.tiling) return r;
      const keep = (c) => (c && c.tileId !== id ? { ...c, tile2Id: c.tile2Id === id ? null : c.tile2Id } : null);
      const walls = {}; Object.entries(r.tiling.walls || {}).forEach(([i, c]) => { const k = keep(c); if (k) walls[i] = k; });
      const fl = keep(r.tiling.floor), tl = { walls }; if (fl) tl.floor = fl;
      return { ...r, tiling: tl };
    }));
    if (tileSel === id) setTileSel(null);
  }
  async function handleTilePhoto(e, id) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    try { updateTile(id, { image: await fileToTileImage(file) }); } catch { setImportError("Image illisible."); }
  }
  function handleTilesCsv(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const list = parseTilesCSV(String(reader.result));
      if (!list.length) { setImportError("Aucun carreau lisible : colonnes attendues « nom ; largeur ; hauteur ; joint (mm) ; couleur »."); return; }
      setImportError(""); setTiles((ts) => [...ts, ...list]);
    };
    reader.readAsText(file);
  }
  function handleCalepinageJson(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !activeRoom) return;
    const reader = new FileReader();
    reader.onload = () => {
      let sc = null;
      try { sc = parseSimulateurCarrelage(JSON.parse(String(reader.result))); } catch { sc = null; }
      if (!sc) { setImportError("Fichier de calepinage non reconnu (attendu : export JSON « simulateur-carrelage »)."); return; }
      const num = (v) => parseFloat(String(v ?? "").replace(",", "."));
      const sz = window.prompt(`Calepinage de ${sc.cols} × ${sc.rows} carreaux. Taille d'un carreau en cm (ex. 15 ou 15x15) :`, "15");
      if (sz == null) return;
      const [w0, h0] = sz.split(/[x×*]/i).map(num), w = w0 > 0 ? w0 : NaN, h = h0 > 0 ? h0 : w;
      if (!(w > 0) || !(h > 0)) { setImportError("Taille de carreau invalide."); return; }
      const jIn = window.prompt("Largeur des joints en mm :", "0");
      if (jIn == null) return;
      const joint = Math.max(0, num(jIn) || 0), j = joint / 10, tw = w + j, th = h + j;
      // Sens de pose : si le calepinage colle mieux à la pièce une fois tourné d'un quart de tour, on propose de le pivoter.
      {
        const xs0 = activeRoom.vertices.map((v) => v.x), ys0 = activeRoom.vertices.map((v) => v.y);
        const rw0 = Math.max(...xs0) - Math.min(...xs0), rh0 = Math.max(...ys0) - Math.min(...ys0);
        const W0 = (sc.cols - 2 + sc.edges.left + sc.edges.right) * tw, H0 = (sc.rows - 2 + sc.edges.top + sc.edges.bottom) * th;
        const fmt = (v) => Math.round(v);
        if (Math.abs(w - h) < 0.01 && Math.abs(W0 - H0) > 5 && Math.abs(W0 - rh0) + Math.abs(H0 - rw0) < Math.abs(W0 - rw0) + Math.abs(H0 - rh0)) {
          const ans = window.prompt(`Le calepinage (${fmt(W0)} × ${fmt(H0)} cm) est dans l'autre sens que la pièce (${fmt(rw0)} × ${fmt(rh0)} cm).\nPivoter de 90° : 1 = sens horaire, 2 = sens antihoraire, 0 = ne pas pivoter`, "1");
          if (ans == null) return;
          if (ans.trim() === "1") sc = rotateSimulateurCarrelage(sc, true);
          else if (ans.trim() === "2") sc = rotateSimulateurCarrelage(sc, false);
        }
      }
      // Carreaux du catalogue : un par texture, réutilisé si déjà importé (même id d'origine).
      const idOf = (tex) => "sc-" + tex, known = new Set(tiles.map((x) => x.id));
      const used = new Set(sc.cells.flat().filter(Boolean).map((c) => c.tex));
      const fresh = sc.textures.filter((t) => used.has(t.id) && !known.has(idOf(t.id))).map((t) => ({ id: idOf(t.id), name: String(t.name || "Carreau").replace(/\.[a-z0-9]+$/i, ""), w, h, joint, color: "#b9b6b0", finish: "mat", image: t.dataUrl }));
      const texOk = new Set(sc.textures.map((t) => t.id));
      // Carreau de base = le plus fréquent ; les autres deviennent des exceptions, les rotations des quarts de tour.
      const cnt = {}; sc.cells.flat().forEach((c) => { if (c && texOk.has(c.tex)) cnt[c.tex] = (cnt[c.tex] || 0) + 1; });
      const baseTex = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      if (!baseTex) { setImportError("Le calepinage ne contient aucun carreau."); return; }
      const overrides = {}, rots = {};
      sc.cells.forEach((row, k) => row.forEach((cell, i) => {
        const key = i + "," + (sc.rows - 1 - k); // ligne 0 du fichier = haut du plan
        if (!cell || !texOk.has(cell.tex)) { overrides[key] = "none"; return; }
        if (cell.tex !== baseTex) overrides[key] = idOf(cell.tex);
        if (cell.q) rots[key] = cell.q;
      }));
      // Calage sur le coin haut-gauche de la pièce, d'après la part visible des carreaux coupés.
      const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y), bx0 = Math.min(...xs), by0 = Math.min(...ys);
      const offX = bx0 - (1 - sc.edges.left) * tw - j / 2;
      const offY = by0 - (1 - sc.edges.top) * th + (sc.rows - 1) * th + j / 2 + h;
      const W = (sc.cols - 2 + sc.edges.left + sc.edges.right) * tw, H = (sc.rows - 2 + sc.edges.top + sc.edges.bottom) * th;
      const rw = Math.max(...xs) - bx0, rh = Math.max(...ys) - by0;
      setTiles((ts) => [...ts, ...fresh]);
      const cur = zoneCfgOf(activeRoom, "floor") || defaultZoneCfg(idOf(baseTex), activeRoom.height);
      writeZone("floor", { ...cur, tileId: idOf(baseTex), tile2Id: null, pattern: "grid", rotation: 0, offX: Math.round(offX * 10) / 10, offY: Math.round(offY * 10) / 10, rand90: false, variation: 0, overrides, rots });
      setTileZone("floor"); setAuto(null);
      const fmt = (v) => Math.round(v) + " cm";
      setImportError(Math.abs(W - rw) > 5 || Math.abs(H - rh) > 5
        ? `Calepinage importé (${fresh.length} carreau(x) ajouté(s) au catalogue). Attention : il couvre ${fmt(W)} × ${fmt(H)} alors que la pièce mesure ${fmt(rw)} × ${fmt(rh)} — vérifie la taille des carreaux, ou ajuste le point de départ.`
        : "");
      viewTop();
    };
    reader.readAsText(file);
  }
  function viewTop() {
    const t = three.current;
    if (!t || !activeRoom) return;
    const xs = activeRoom.vertices.map((v) => v.x), ys = activeRoom.vertices.map((v) => v.y);
    t.target.set((Math.min(...xs) + Math.max(...xs)) / 200, 0, (Math.min(...ys) + Math.max(...ys)) / 200);
    t.spherical.phi = 0.16; t.spherical.theta = 0;
    t.spherical.radius = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 100) / 100 * 1.5 + 1;
    t.updateCamera();
  }
  function viewWall(i) {
    const t = three.current, w = activeRoom && wallInfo(activeRoom, i);
    if (!t || !w) return;
    t.target.set((w.A.x + w.dir.x * w.L / 2) / 100, activeRoom.height / 200, (w.A.y + w.dir.y * w.L / 2) / 100);
    t.spherical.theta = Math.atan2(w.n.x, w.n.y); t.spherical.phi = 1.45;
    t.spherical.radius = Math.min(25, Math.max(w.L, activeRoom.height) / 100 * 1.25 + 0.8);
    t.updateCamera();
  }
  function viewPerspective() {
    const t = three.current;
    if (!t) return;
    t.spherical.phi = Math.PI / 3; t.spherical.theta = Math.PI / 4;
    t.updateCamera();
  }
  const tileSummary = useMemo(() => (mode === "carrelage" ? tilingSummary(rooms, items, tiles) : null), [mode, rooms, items, tiles]);

  function closeMenu(e) {
    const d = e.currentTarget.closest("details");
    if (d) d.open = false;
  }
  useEffect(() => {
    if (selectedUid) document.getElementById(`row-${selectedUid}`)?.scrollIntoView({ block: "nearest" });
  }, [selectedUid]);
  const catalogQ = catalogQuery.trim().toLowerCase();
  const renderCatalogRow = (c) => (
    <div className="catalog-item compact" key={c.id} title={c.note} onClick={() => addItem(c.id)}>
      <div className="swatch" style={{ background: c.color }} />
      <div className="meta">
        <div className="name">{c.name}</div>
        <div className="dims">{c.defaultWidth}×{c.defaultDepth} cm par défaut</div>
      </div>
      <span className="add">+</span>
    </div>
  );

  const selectedEntry = selectedUid ? catalogById[items.find((it) => it.uid === selectedUid)?.catalogId] : null;

  return (
    <div className="app">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap');
        * { box-sizing: border-box; }
        .app { font-family: 'IBM Plex Sans', sans-serif; background:#eef1f4; color:#1d2733; display:flex; flex-direction:column; height:100%; min-height:760px; }
        .header { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; border-bottom:1px solid #d7dde3; background:#ffffff; flex-wrap:wrap; gap:8px; }
        .header h1 { font-size:15px; letter-spacing:.04em; text-transform:uppercase; font-weight:600; margin:0; color:#1d2733; }
        .header .sub { font-family:'IBM Plex Mono',monospace; font-size:11px; color:#1f6f93; margin-top:2px; }
        .btn { font-family:'IBM Plex Mono',monospace; font-size:12px; background:#f3f5f7; color:#1d2733; border:1px solid #c7d0d9; padding:7px 10px; border-radius:3px; cursor:pointer; }
        .btn:hover { border-color:#1f6f93; color:#1f6f93; }
        .btn:disabled { opacity:.4; cursor:default; }
        .btn.primary { background:#e2711d; color:#fff; border-color:#e2711d; font-weight:600; }
        .btn.primary:hover { background:#c95f13; border-color:#c95f13; color:#fff; }
        .project-bar { display:flex; align-items:center; gap:8px; padding:8px 18px; background:#f7f9fa; border-bottom:1px solid #d7dde3; flex-wrap:wrap; }
        .project-bar label { font-family:'IBM Plex Mono',monospace; font-size:10px; text-transform:uppercase; letter-spacing:.05em; color:#6b7789; }
        .project-bar .select { width:auto; min-width:160px; }
        .autosave-hint { font-family:'IBM Plex Mono',monospace; font-size:10px; color:#8b96a3; margin-left:auto; }
        .body { display:flex; flex:1; min-height:0; }
        .sidebar, .sidebar-right { width:310px; background:#ffffff; display:flex; flex-direction:column; }
        .sidebar { border-right:1px solid #d7dde3; }
        .sidebar-right { border-left:1px solid #d7dde3; }
        .tabs { display:flex; border-bottom:1px solid #d7dde3; }
        .tab { flex:1; padding:10px 0; text-align:center; font-family:'IBM Plex Mono',monospace; font-size:10.5px; letter-spacing:.02em; text-transform:uppercase; background:none; border:none; color:#6b7789; cursor:pointer; border-bottom:2px solid transparent; }
        .tab.active { color:#1f6f93; border-bottom-color:#1f6f93; }
        .panel { padding:16px; overflow-y:auto; flex:1; min-height:0; }
        .field { margin-bottom:14px; }
        .field label { display:block; font-family:'IBM Plex Mono',monospace; font-size:10px; text-transform:uppercase; letter-spacing:.05em; color:#6b7789; margin-bottom:5px; }
        .field input[type=number], .select { width:100%; background:#ffffff; border:1px solid #c7d0d9; color:#1d2733; padding:7px 8px; border-radius:3px; font-family:'IBM Plex Mono',monospace; font-size:12px; }
        .select.small { padding:4px 6px; font-size:11px; width:auto; }
        input[type=range] { width:100%; accent-color:#e2711d; }
        .section-label { font-family:'IBM Plex Mono',monospace; font-size:10px; text-transform:uppercase; letter-spacing:.06em; color:#1f6f93; padding:8px 0; }
        .room-row { display:flex; align-items:center; gap:6px; margin-bottom:10px; }
        .vertex-row { display:flex; align-items:center; gap:6px; margin-bottom:6px; }
        .vertex-row .vlabel { width:26px; font-family:'IBM Plex Mono',monospace; font-size:10px; color:#6b7789; }
        .vertex-row input { width:100%; background:#ffffff; border:1px solid #c7d0d9; color:#1d2733; padding:5px 6px; border-radius:3px; font-family:'IBM Plex Mono',monospace; font-size:11px; }
        .catalog-item { border:1px solid #d7dde3; border-radius:4px; padding:10px; margin-bottom:8px; display:flex; align-items:center; gap:10px; }
        .swatch { width:14px; height:14px; border-radius:2px; flex-shrink:0; border:1px solid #b9c2cc; }
        .catalog-item .meta { flex:1; }
        .catalog-item .name { font-size:12px; font-weight:500; }
        .catalog-item .dims { font-family:'IBM Plex Mono',monospace; font-size:10px; color:#6b7789; margin-top:2px; }
        .layout-row { border:1px solid #d7dde3; border-radius:4px; padding:8px 10px; margin-bottom:6px; cursor:pointer; }
        .layout-row.selected { border-color:#e2711d; background:#fff1e2; }
        .layout-row .top { display:flex; justify-content:space-between; align-items:center; }
        .layout-row .name { font-size:12px; }
        .layout-row .w { font-family:'IBM Plex Mono',monospace; font-size:11px; color:#1f6f93; }
        .row-actions { display:flex; gap:4px; margin-top:8px; align-items:center; flex-wrap:wrap; }
        .row-actions button { font-size:11px; padding:3px 7px; }
        .warning { background:#fdeaea; border:1px solid #d64545; color:#8a2020; font-family:'IBM Plex Mono',monospace; font-size:11px; padding:6px 8px; border-radius:3px; margin-bottom:8px; }
        .main { flex:1; display:flex; flex-direction:column; min-width:0; background:#ffffff; }
        .editor2d-wrap { position:relative; flex:1; min-height:280px; border-bottom:1px solid #d7dde3; padding:6px; }
        .editor2d-wrap svg { user-select:none; -webkit-user-select:none; }
        .editor2d-wrap svg.drawing > :not(:last-child) { pointer-events:none; }
        .plan-zoom { position:absolute; top:10px; right:10px; display:flex; align-items:center; gap:4px; background:rgba(255,255,255,.92); border:1px solid #d7dde3; border-radius:4px; padding:4px; z-index:4; }
        .plan-zoom .btn { padding:4px 9px; min-width:30px; }
        .plan-zoom span { font-family:'IBM Plex Mono',monospace; font-size:11px; min-width:46px; text-align:center; color:#1d2733; }
        .draw-bar { position:absolute; left:10px; bottom:10px; right:10px; max-width:640px; display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; background:rgba(255,255,255,.95); border:1.5px solid #e2711d; border-radius:4px; padding:6px 8px; font-family:'IBM Plex Mono',monospace; font-size:11px; color:#1d2733; z-index:4; }
        .draw-bar b { color:#e2711d; }
        .draw-actions { display:flex; gap:4px; margin-left:auto; }
        .draw-actions .btn { padding:4px 8px; font-size:11px; }
        .shape-seg { display:flex; gap:4px; margin-bottom:8px; }
        .shape-seg .btn { flex:1; }
        .wall-edit-input { position:absolute; transform:translate(-50%,-50%); width:64px; font-family:'IBM Plex Mono',monospace; font-size:12px; text-align:center; padding:3px 4px; border:1.5px solid #e2711d; border-radius:3px; background:#fff; color:#1d2733; z-index:5; }
        .viewer3d-bar { display:flex; align-items:center; justify-content:space-between; padding:8px 12px; border-bottom:1px solid #d7dde3; }
        .viewer3d-wrap { height:320px; }
        .body.is3d .sidebar, .body.is3d .sidebar-right, .body.is3d .editor2d-wrap, .body.is3d .footer-hint { display:none; }
        .body.is3d .main { min-height:0; }
        .sun-ctl { display:flex; align-items:center; gap:12px; flex-wrap:wrap; font-family:'IBM Plex Mono',monospace; font-size:10px; color:#1f6f93; }
        .sun-ctl label { display:flex; align-items:center; gap:6px; }
        .sun-ctl input[type=range] { width:110px; }
        .body.is3d .viewer3d-wrap { position:relative; flex:1; height:calc(100vh - 130px); min-height:60vh; }
        @media (max-width: 860px) { .body.is3d .viewer3d-wrap { height:calc(100vh - 230px); } }
        .body.is3d .viewer3d-wrap > div, .body.istile .viewer3d-wrap > div { position:absolute; inset:0; height:auto; }
        .body.istile .editor2d-wrap, .body.istile .footer-hint { display:none; }
        .body.istile .main { min-height:0; }
        .body.istile .viewer3d-wrap { position:relative; flex:1; height:calc(100vh - 130px); min-height:50vh; }
        @media (max-width: 860px) { .body.istile .viewer3d-wrap { height:50vh; flex:none; } }
        .tile-plan { user-select:none; -webkit-user-select:none; position:absolute; inset:0; z-index:3; background:#fff; overflow:hidden; display:flex; flex-direction:column; }
        .body.istile .viewer3d-wrap > .tile-plan.full { position:fixed; inset:0; height:auto; z-index:60; }
        .tile-plan-scroll { flex:1; min-height:0; overflow:auto; -webkit-overflow-scrolling:touch; }
        .tile-plan-bar { flex:none; max-height:55%; overflow-y:auto; display:flex; flex-direction:column; gap:6px; padding:6px 10px; background:#f4f7f9; border-bottom:1px solid #d7dde3; font-size:12px; font-family:'IBM Plex Mono',monospace; color:#1f6f93; }
        .tp-row { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
        .tp-row .select { width:auto; min-width:0; flex:1 1 130px; }
        .tp-zone { max-width:130px; flex:0 1 auto !important; }
        .tp-hl { display:flex; align-items:center; gap:4px; margin:0; }
        .tp-hl .dot { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:2px; }
        .tp-zoom { display:flex; align-items:center; gap:4px; margin-left:auto; }
        .auto-chips { display:flex; gap:6px; overflow-x:auto; padding-bottom:4px; }
        .auto-chip { flex:none; display:flex; flex-direction:column; align-items:center; gap:2px; width:64px; padding:4px; border:2px solid #c7d0d9; border-radius:6px; background:#fff; color:#6b7789; cursor:pointer; font-size:10px; opacity:.55; }
        .auto-chip.on { border-color:#1f6f93; opacity:1; color:#1d2733; }
        .auto-chip .tile-swatch { width:40px; height:40px; }
        .auto-chip small { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .lot-bar { flex-basis:100%; display:flex; flex-wrap:wrap; align-items:center; gap:6px; color:#1d2733; }
        @media (max-width: 860px) { .lot-bar { flex-wrap:nowrap; overflow-x:auto; padding-bottom:4px; } .lot-bar > * { flex:none; } }
        @media (pointer: coarse) { .tile-plan .btn, .tile-plan .select { min-height:40px; font-size:14px; } }
        .lot-sep { color:#6b7789; margin-left:6px; }
        .auto-grid { display:flex; gap:6px; overflow-x:auto; scroll-snap-type:x proximity; padding-bottom:4px; }
        .auto-thumb { flex:0 0 150px; scroll-snap-align:start; padding:0; border:2px solid #c7d0d9; border-radius:6px; background:#f4f6f8; cursor:pointer; overflow:hidden; display:flex; flex-direction:column; }
        .auto-thumb.active { border-color:#e2711d; box-shadow:0 0 0 2px rgba(226,113,29,.35); }
        .auto-thumb:hover { border-color:#e2711d; }
        .auto-thumb canvas { width:100%; height:auto; display:block; }
        .auto-thumb span { font-size:11px; padding:2px 4px; color:#1d2733; }
        .tile-plan-bar .seg { display:flex; gap:2px; }
        .tile-plan-svg { display:block; cursor:crosshair; }
        .zone-list { display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-bottom:6px; }
        .zone-btn { display:flex; flex-direction:column; align-items:flex-start; gap:1px; padding:6px 8px; border:1px solid #c7d0d9; border-radius:3px; background:#fff; cursor:pointer; font-size:12px; text-align:left; color:#1d2733; }
        .zone-btn.active { border-color:#e2711d; background:#fff4ec; }
        .zone-btn .zsub { font-size:10px; color:#6b7789; }
        .tile-form { display:flex; flex-direction:column; gap:8px; padding:6px 0; }
        .tile-row { border:1px solid #d7dde3; border-radius:3px; margin-bottom:4px; padding:6px; }
        .tile-row.selected { border-color:#1f6f93; }
        .tile-row .top { display:flex; align-items:center; gap:8px; cursor:pointer; font-size:12px; }
        .tile-row .name { flex:1; }
        .tile-row .w { font-family:'IBM Plex Mono',monospace; font-size:10px; color:#6b7789; }
        .tile-swatch { width:26px; height:26px; border-radius:3px; border:1px solid #c7d0d9; flex:none; }
        .qty-line { font-size:11px; color:#6b7789; margin-top:2px; }
        .row-actions { display:flex; flex-wrap:wrap; gap:4px; margin:6px 0; }
        .viewer3d-wrap > div { width:100%; height:100%; cursor:grab; touch-action:none; }
        .dim-text { font-family:'IBM Plex Mono',monospace; fill:#1f6f93; }
        .footer-hint { font-family:'IBM Plex Mono',monospace; font-size:10px; color:#6b7789; padding:8px 12px; border-bottom:1px solid #d7dde3; }
        .empty { color:#8b96a3; font-size:12px; padding:20px 0; text-align:center; }
        .radii-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
        .radii-grid label { grid-column:1 / -1; }

        .header { gap:12px; padding:10px 18px; position:relative; }
        .header .select { width:auto; min-width:140px; max-width:220px; padding:6px 8px; }
        .header-right { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
        .steps { display:flex; gap:4px; background:#eef1f4; padding:3px; border-radius:6px; }
        .step { font-family:'IBM Plex Mono',monospace; font-size:12px; border:none; background:none; padding:7px 16px; border-radius:4px; cursor:pointer; color:#6b7789; }
        .step b { display:inline-block; width:18px; height:18px; line-height:18px; border-radius:50%; background:#c7d0d9; color:#fff; font-size:11px; text-align:center; margin-right:6px; }
        .step.active { background:#ffffff; color:#1d2733; font-weight:600; box-shadow:0 1px 2px rgba(0,0,0,.14); }
        .step.active b { background:#e2711d; }
        .menu { position:relative; }
        .menu > summary { list-style:none; }
        .menu > summary::-webkit-details-marker { display:none; }
        .menu-list { position:absolute; right:0; top:calc(100% + 4px); background:#ffffff; border:1px solid #c7d0d9; border-radius:4px; box-shadow:0 6px 18px rgba(0,0,0,.14); z-index:20; min-width:210px; display:flex; flex-direction:column; padding:4px; }
        .menu-list button { text-align:left; border:none; background:none; padding:8px 10px; font-family:'IBM Plex Mono',monospace; font-size:12px; cursor:pointer; border-radius:3px; color:#1d2733; }
        .menu-list button:hover:not(:disabled) { background:#eef1f4; color:#1f6f93; }
        .menu-list button:disabled { opacity:.4; cursor:default; }
        .menu-list hr { border:none; border-top:1px solid #e3e7ec; margin:4px 0; width:100%; }
        .menu-note { font-family:'IBM Plex Mono',monospace; font-size:10px; color:#8b96a3; padding:6px 10px 4px; }
        .panel-title { padding:11px 16px; font-family:'IBM Plex Mono',monospace; font-size:10.5px; letter-spacing:.04em; text-transform:uppercase; color:#1f6f93; border-bottom:1px solid #d7dde3; }
        .sub-label { font-family:'IBM Plex Mono',monospace; font-size:10px; color:#8b96a3; margin:8px 0 4px; }
        .field-row { display:flex; gap:10px; }
        .field-row > .field { flex:1; margin-bottom:6px; }
        .stat { font-family:'IBM Plex Mono',monospace; font-size:13px; padding:7px 0; }
        .fold { border-top:1px solid #e3e7ec; margin-top:12px; }
        .fold > summary { cursor:pointer; padding:10px 0; font-family:'IBM Plex Mono',monospace; font-size:10px; text-transform:uppercase; letter-spacing:.06em; color:#1f6f93; display:flex; align-items:center; gap:6px; }
        .fold[open] > summary { padding-bottom:8px; }
        .fold .count { font-size:10px; color:#8b96a3; background:#eef1f4; border-radius:8px; padding:1px 7px; }
        .search { width:100%; box-sizing:border-box; background:#ffffff; border:1px solid #c7d0d9; padding:8px 10px; border-radius:3px; font-family:'IBM Plex Mono',monospace; font-size:12px; margin-bottom:4px; }
        .catalog-item.compact { padding:6px 8px; margin-bottom:4px; gap:8px; cursor:pointer; }
        .catalog-item.compact:hover { border-color:#1f6f93; background:#f5fafc; }
        .catalog-item .add { color:#1f6f93; font-family:'IBM Plex Mono',monospace; font-size:16px; line-height:1; padding:0 4px; }
        .next-btn { width:100%; margin-top:18px; padding:10px; }
        .layout-row .top { cursor:pointer; }
        @media (max-width: 860px) {
          .app { min-height: 100vh; height: auto; }
          .body { flex-direction: column; }
          .project-bar { padding: 8px 12px; }
          .autosave-hint { display: none; }
          .sidebar, .sidebar-right { width: 100%; max-height: 42vh; min-height: 0; overflow: hidden; border: none; border-bottom: 1px solid #d7dde3; }
          .header { padding: 10px 12px; }
          .header h1 { font-size: 13px; }
          .header .sub { font-size: 10px; }
          .header { gap: 8px; }
          .steps { order: 3; width: 100%; }
          .step { flex: 1; }
          .menu { position: static; }
          .menu-list { left: 12px; right: 12px; top: auto; margin-top: 4px; }
          .btn { font-size: 11px; padding: 6px 8px; }
          .editor2d-wrap { min-height: 260px; }
          .viewer3d-wrap { height: 260px; }
          .field input[type=number], .vertex-row input, .select { font-size: 16px; }
        }
        @media (max-width: 480px) {
          .tabs { overflow-x: auto; -webkit-overflow-scrolling: touch; }
          .tab { flex: 0 0 auto; padding: 10px 16px; }
        }
      `}</style>

      <div className="header">
        <h1>Atelier Appartement <span className="build-date" title="Date de déploiement de cette version">{BUILD_LABEL}</span></h1>
        <div className="steps">
          <button className={`step ${mode === "plan" ? "active" : ""}`} onClick={() => switchMode("plan")}><b>1</b>Plan</button>
          <button className={`step ${mode === "meubles" ? "active" : ""}`} onClick={() => switchMode("meubles")}><b>2</b>Meubles</button>
          <button className={`step ${mode === "3d" ? "active" : ""}`} onClick={() => switchMode("3d")}><b>3</b>3D</button>
          <button className={`step ${mode === "carrelage" ? "active" : ""}`} onClick={() => switchMode("carrelage")}><b>4</b>Carrelage</button>
        </div>
        <div className="header-right">
          <input ref={fileInputRef} type="file" accept="application/json" style={{ display: "none" }} onChange={handleImportFile} />
          <select className="select" value={activeProjectId} onChange={(e) => switchProject(e.target.value)}>
            {Object.values(projects).sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <details className="menu">
            <summary className="btn">Projet ▾</summary>
            <div className="menu-list" onClick={closeMenu}>
              <button onClick={createNewProject}>Nouveau projet</button>
              <button onClick={renameActiveProject}>Renommer</button>
              <button onClick={deleteActiveProject} disabled={Object.keys(projects).length <= 1}>Supprimer</button>
              <hr />
              <button onClick={triggerImport}>Importer (JSON)</button>
              <button onClick={handleExportProject}>Exporter (JSON)</button>
              <hr />
              <button onClick={() => { if (window.confirm("Réinitialiser le projet actif ? Les pièces et objets seront effacés.")) resetAll(); }}>Réinitialiser</button>
              <div className="menu-note">Enregistré automatiquement dans ce navigateur</div>
            </div>
          </details>
          <details className="menu">
            <summary className="btn primary">Exporter ▾</summary>
            <div className="menu-list" onClick={closeMenu}>
              <button onClick={() => exportFloorPlanSVG(rooms, items)}>Plan pro (SVG)</button>
              <button onClick={() => exportMaterialsCSV(rooms, items)} disabled={items.length === 0}>Liste de matériel (CSV)</button>
              <button onClick={() => exportGLTF(roomItemsComputed, "glb")} disabled={roomItemsComputed.length === 0}>Modèle 3D (GLB)</button>
              <button onClick={exportView3DPNG} disabled={!show3D}>Vue 3D en cours (PNG)</button>
              <button onClick={() => exportGLTF(roomItemsComputed)} disabled={roomItemsComputed.length === 0}>Modèle 3D (GLTF)</button>
            </div>
          </details>
        </div>
      </div>
      {importError && <div className="warning" style={{ margin: "8px 18px 0" }}>{importError}</div>}

      <div className={`body ${mode === "3d" ? "is3d" : mode === "carrelage" ? "istile" : ""}`}>
        <div className="sidebar">
          <div className="panel">
            <div className="section-label">Pièce</div>
            <div className="room-row">
              <select className="select" value={activeRoomId} onChange={(e) => setActiveRoomId(e.target.value)}>
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            {mode === "plan" && activeRoom && (
              <>
                <div className="row-actions" style={{ marginTop: -4 }}>
                  <button className="btn" onClick={addRoom}>+ Nouvelle pièce</button>
                  <button className="btn" onClick={renameRoom}>Renommer</button>
                  <button className="btn" onClick={deleteRoom} disabled={rooms.length <= 1}>Supprimer</button>
                </div>

                <div className="section-label" style={{ marginTop: 8 }}>Forme de la pièce</div>
                <div className="shape-seg">
                  <button className={`btn ${roomShape.kind === "rect" ? "primary" : ""}`} onClick={() => setRoomShape((s) => ({ ...s, kind: "rect" }))}>▭ Rectangle</button>
                  <button className={`btn ${roomShape.kind === "L" ? "primary" : ""}`} onClick={() => setRoomShape((s) => ({ ...s, kind: "L" }))}>⌐ En L</button>
                </div>
                <div className="field-row">
                  <div className="field"><label>Largeur (cm)</label><input type="number" min={20} value={roomShape.w} onChange={(e) => setRoomShape((s) => ({ ...s, w: Number(e.target.value) || 0 }))} /></div>
                  <div className="field"><label>Profondeur (cm)</label><input type="number" min={20} value={roomShape.d} onChange={(e) => setRoomShape((s) => ({ ...s, d: Number(e.target.value) || 0 }))} /></div>
                </div>
                {roomShape.kind === "L" && (
                  <div className="field-row">
                    <div className="field"><label>Découpe larg.</label><input type="number" min={10} value={roomShape.a} onChange={(e) => setRoomShape((s) => ({ ...s, a: Number(e.target.value) || 0 }))} /></div>
                    <div className="field"><label>Découpe prof.</label><input type="number" min={10} value={roomShape.b} onChange={(e) => setRoomShape((s) => ({ ...s, b: Number(e.target.value) || 0 }))} /></div>
                  </div>
                )}
                {roomShape.kind === "L" && (
                  <div className="field"><label>Coin de la découpe</label>
                    <select className="select" value={roomShape.corner} onChange={(e) => setRoomShape((s) => ({ ...s, corner: e.target.value }))}>
                      <option value="nw">↖ en haut à gauche</option><option value="ne">↗ en haut à droite</option>
                      <option value="sw">↙ en bas à gauche</option><option value="se">↘ en bas à droite</option>
                    </select>
                  </div>
                )}
                <div className="row-actions">
                  <button className="btn primary" onClick={applyRoomShape} title="Remplace le contour de la pièce active">Appliquer la forme</button>
                  <button className={`btn ${draw ? "primary" : ""}`} onClick={() => (draw ? setDraw(null) : startDraw())} title="Clique les angles un par un sur le plan">{draw ? "Annuler le tracé" : "✎ Tracer au clic"}</button>
                </div>
                <div className="field-row" style={{ marginTop: 12 }}>
                  <div className="field">
                    <label>Hauteur (cm)</label>
                    <input type="number" value={activeRoom.height} onChange={(e) => updateRoomHeight(Number(e.target.value) || 0)} />
                  </div>
                  <div className="field"><label>Surface</label><div className="stat">{roomArea} m²</div></div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Couleur des murs</label>
                    <input type="color" value={activeRoom.wallColor || DEFAULT_WALL} onChange={(e) => updateRoomWallColor(e.target.value)} style={{ width: "100%", height: 32, padding: 2, border: "1px solid #c7d0d9", borderRadius: 3 }} />
                  </div>
                  {(activeRoom.floor || DEFAULT_FLOOR).type === "none" && (
                    <div className="field">
                      <label>Couleur du sol</label>
                      <input type="color" value={(activeRoom.floor || DEFAULT_FLOOR).color} onChange={(e) => updateRoomFloor({ color: e.target.value })} style={{ width: "100%", height: 32, padding: 2, border: "1px solid #c7d0d9", borderRadius: 3 }} />
                    </div>
                  )}
                </div>

                <div className="section-label">Ajouter une ouverture</div>
                {PLAN_GROUPS.map((g) => (
                  <div key={g}>
                    <div className="sub-label">{g}</div>
                    {CATALOG.filter((c) => c.group === g).map(renderCatalogRow)}
                  </div>
                ))}

                <details className="fold">
                  <summary>Murs — coordonnées des sommets</summary>
              {activeRoom.vertices.map((v, i) => (
                <div className="vertex-row" key={i}>
                  <span className="vlabel">P{i + 1}</span>
                  <input type="number" value={v.x} onChange={(e) => updateVertex(i, "x", Number(e.target.value) || 0)} />
                  <input type="number" value={v.y} onChange={(e) => updateVertex(i, "y", Number(e.target.value) || 0)} />
                  <button className="btn" onClick={() => removeVertex(i)} disabled={activeRoom.vertices.length <= 3}>×</button>
                </div>
              ))}
              <button className="btn" style={{ width: "100%", marginTop: 4 }} onClick={addVertex}>+ Ajouter un sommet</button>
                </details>
                <details className="fold">
                  <summary>Revêtement de sol</summary>
              <div className="field">
                <label>Motif</label>
                <select className="select" value={(activeRoom.floor || DEFAULT_FLOOR).type} onChange={(e) => updateRoomFloor({ type: e.target.value })}>
                  {FLOOR_TYPES.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
              {(activeRoom.floor || DEFAULT_FLOOR).type !== "none" && (
                <>
                  <div className="field">
                    <label>{(activeRoom.floor.type || "").startsWith("parquet") ? "Largeur des lames (cm)" : "Taille du carreau (cm)"}</label>
                    <input type="number" min={2} max={120} value={activeRoom.floor.size}
                      onChange={(e) => updateRoomFloor({ size: Math.max(2, Number(e.target.value) || 2) })} />
                  </div>
                  {activeRoom.floor.type === "parquet-droit" && (
                    <div className="field">
                      <label>Longueur des lames (cm)</label>
                      <input type="number" min={activeRoom.floor.size * 1.5} max={300} value={activeRoom.floor.size2}
                        onChange={(e) => updateRoomFloor({ size2: Math.max(activeRoom.floor.size * 1.5, Number(e.target.value) || 0) })} />
                    </div>
                  )}
                  <div className="field">
                    <label>Couleur principale</label>
                    <input type="color" value={activeRoom.floor.color} onChange={(e) => updateRoomFloor({ color: e.target.value })} style={{ width: "100%", height: 32, padding: 2, border: "1px solid #c7d0d9", borderRadius: 3 }} />
                  </div>
                  <div className="field">
                    <label>{activeRoom.floor.type === "carrelage-quadrillage" ? "Couleur des joints" : "Couleur secondaire"}</label>
                    <input type="color" value={activeRoom.floor.colorAlt} onChange={(e) => updateRoomFloor({ colorAlt: e.target.value })} style={{ width: "100%", height: 32, padding: 2, border: "1px solid #c7d0d9", borderRadius: 3 }} />
                  </div>
                  <div className="field">
                    <label>Orientation du motif : {activeRoom.floor.rotation}°</label>
                    <input type="range" min={0} max={165} step={15} value={activeRoom.floor.rotation} onChange={(e) => updateRoomFloor({ rotation: Number(e.target.value) })} />
                  </div>
                </>
              )}
                </details>
                <button className="btn primary next-btn" onClick={() => switchMode("meubles")}>Passer aux meubles →</button>
              </>
            )}
            {mode === "meubles" && (
              <>
                <input className="search" type="search" placeholder="Rechercher un meuble…" value={catalogQuery} onChange={(e) => setCatalogQuery(e.target.value)} />
                {FURNITURE_GROUPS.map((g) => {
                  const entries = CATALOG.filter((c) => c.group === g && (!catalogQ || c.name.toLowerCase().includes(catalogQ)));
                  if (entries.length === 0) return null;
                  return (
                    <details className="fold" key={g} open={catalogQ ? true : g === FURNITURE_GROUPS[0]}>
                      <summary>{g} <span className="count">{entries.length}</span></summary>
                      {entries.map(renderCatalogRow)}
                    </details>
                  );
                })}
                <button className="btn next-btn" onClick={() => switchMode("plan")}>← Modifier le plan</button>
              </>
            )}
            {mode === "carrelage" && activeRoom && (
              <>
                <div className="section-label">Surfaces à carreler</div>
                <div className="zone-list">
                  {zoneKeys.map((z) => {
                    const c = zoneCfgOf(activeRoom, z.key), tl = c && tileById[c.tileId];
                    return (
                      <button key={z.key} className={`zone-btn ${tileZone === z.key ? "active" : ""}`} onClick={() => { setTileZone(z.key); if (z.i != null) viewWall(z.i); else viewTop(); }}>
                        <span>{z.label}{z.i != null ? ` · ${(wallInfo(activeRoom, z.i).L / 100).toFixed(2)} m` : ""}</span>
                        <span className="zsub">{tl ? tl.name : "—"}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="section-label">Réglage — {zoneKeys.find((z) => z.key === tileZone)?.label}</div>
                {tiles.length === 0 ? (
                  <div className="empty">Ajoute d'abord un carreau au catalogue ci-dessous.</div>
                ) : (
                  <div className="tile-form">
                    <div className="field"><label>Carreau</label>
                      <select className="select" value={zoneCfg?.tileId || ""} onChange={(e) => (e.target.value ? patchZone(tileZone, { tileId: e.target.value }) : writeZone(tileZone, null))}>
                        <option value="">— pas de carrelage —</option>
                        {tiles.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.w}×{x.h})</option>)}
                      </select>
                    </div>
                    {zoneCfg && (
                      <>
                        <div className="field"><label>Disposition</label>
                          <select className="select" value={zoneCfg.pattern} onChange={(e) => patchZone(tileZone, e.target.value === "herring" && !zoneCfg.rotation ? { pattern: "herring", rotation: 45 } : { pattern: e.target.value })}>
                            {TILE_PATTERNS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                          </select>
                        </div>
                        {zoneCfg.pattern === "herring" && (
                          <div className="menu-note">Bâtons rompus : baguettes alternées couchées / debout. Rotation 45° = chevrons d'axe vertical, 135° = axe horizontal, 0° = en escalier.{tileById[zoneCfg.tileId] && Math.abs(tileById[zoneCfg.tileId].w - tileById[zoneCfg.tileId].h) < 0.01 ? " Ce carreau est carré : choisis une baguette rectangulaire (ex. 7,5×30) pour obtenir l'effet." : ""}</div>
                        )}
                        {zoneCfg.pattern === "checker" && (
                          <div className="field"><label>2e carreau du damier</label>
                            <select className="select" value={zoneCfg.tile2Id || ""} onChange={(e) => patchZone(tileZone, { tile2Id: e.target.value || null })}>
                              <option value="">— même carreau —</option>
                              {tiles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                            </select>
                          </div>
                        )}
                        <div className="field"><label>Rotation du calepinage (°) — 45 = pose en diagonale</label>
                          <div style={{ display: "flex", gap: 4 }}>
                            <input type="number" value={zoneCfg.rotation} onChange={(e) => patchZone(tileZone, { rotation: Number(e.target.value) || 0 })} />
                            {[0, 45, 90].map((a) => <button key={a} className="btn" onClick={() => patchZone(tileZone, { rotation: a })}>{a}°</button>)}
                          </div>
                        </div>
                        <div className="field"><label>Point de départ X / Y (cm) — {tileZone === "floor" ? "repère du plan" : "depuis le début du mur et le sol"}</label>
                          <div style={{ display: "flex", gap: 4 }}>
                            <input type="number" value={zoneCfg.offX} onChange={(e) => patchZone(tileZone, { offX: Number(e.target.value) || 0 })} />
                            <input type="number" value={zoneCfg.offY} onChange={(e) => patchZone(tileZone, { offY: Number(e.target.value) || 0 })} />
                          </div>
                        </div>
                        {tileZone !== "floor" && (
                          <div className="field"><label>Hauteur de pose (cm)</label>
                            <DimInput value={zoneCfg.height ?? activeRoom.height} onCommit={(n) => patchZone(tileZone, { height: Math.min(n, activeRoom.height) })} />
                          </div>
                        )}
                        <div className="field-row">
                          <div className="field"><label>Couleur des joints</label>
                            <input type="color" value={zoneCfg.jointColor} onChange={(e) => patchZone(tileZone, { jointColor: e.target.value })} style={{ width: "100%", height: 32, padding: 2, border: "1px solid #c7d0d9", borderRadius: 3 }} />
                          </div>
                          <div className="field"><label>Variation de teinte {zoneCfg.variation} %</label>
                            <input type="range" min="0" max="10" value={zoneCfg.variation} onChange={(e) => patchZone(tileZone, { variation: Number(e.target.value) })} />
                          </div>
                        </div>
                        <label className="check"><input type="checkbox" checked={!!zoneCfg.rand90} onChange={(e) => patchZone(tileZone, { rand90: e.target.checked })} /> Orientation à 90° aléatoire (carreaux carrés, ex. ciment)</label>
                        <div className="field-row" style={{ display: "block" }}>
                          <div className="section-label" style={{ padding: "6px 0 2px" }}>Carreau par carreau</div>
                          <label className="check"><input type="checkbox" checked={brush.on} onChange={(e) => { setBrush((b) => ({ ...b, on: e.target.checked, tileId: b.tileId || tiles[0]?.id || "" })); if (e.target.checked && tileZone === "floor") viewTop(); }} /> Pinceau : cliquer un carreau (plan 2D ou vue 3D) pour le remplacer ou le pivoter</label>
                          {brush.on && (
                            <>
                              <select className="select" value={brush.tileId} onChange={(e) => setBrush((b) => ({ ...b, tileId: e.target.value }))}>
                                {tiles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                                <option value="rot">↻ Pivoter de 90° (à chaque clic)</option>
                                <option value="none">Aucun carreau (laisser vide)</option>
                                <option value="base">Gomme : revenir au carreau de base</option>
                              </select>
                              <div className="menu-note">Le carreau posé garde sa vraie taille : la case est remplie de ces carreaux, coupés au bord ; le triangle du plan 2D indique l'orientation. {Object.keys(zoneCfg.overrides || {}).length} exception(s) et {Object.keys(zoneCfg.rots || {}).length} rotation(s) sur cette surface. Si tu changes le carreau de base, la rotation ou le point de départ, les exceptions restent à leur numéro de case.</div>
                              {hasExceptions(zoneCfg) && <button className="btn" onClick={() => patchZone(tileZone, { overrides: {}, rots: {} })}>Effacer les exceptions et rotations</button>}
                            </>
                          )}
                        </div>
                        <div className="row-actions">
                          {tileZone === "floor" ? <button className="btn" onClick={viewTop}>Vue de dessus</button> : <button className="btn" onClick={() => viewWall(Number(tileZone.slice(1)))}>Voir ce mur</button>}
                          {tileZone !== "floor" && <button className="btn" onClick={applyToAllWalls}>Appliquer à tous les murs</button>}
                          <button className="btn" onClick={() => writeZone(tileZone, null)}>Retirer</button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                <div className="section-label">Catalogue de carreaux</div>
                <input ref={tileFileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => handleTilePhoto(e, tileSel)} />
                <input ref={tileCsvRef} type="file" accept=".csv,.txt,text/csv,text/plain" style={{ display: "none" }} onChange={handleTilesCsv} />
                <input ref={calepJsonRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={handleCalepinageJson} />
                {tiles.map((x) => (
                  <div key={x.id} className={`tile-row ${tileSel === x.id ? "selected" : ""}`}>
                    <div className="top" onClick={() => setTileSel(tileSel === x.id ? null : x.id)}>
                      <span className="tile-swatch" style={{ background: x.image ? `url(${x.image}) center/cover` : x.color }} />
                      <span className="name">{x.name}</span>
                      <span className="w">{x.w}×{x.h}</span>
                    </div>
                    {tileSel === x.id && (
                      <div className="tile-form">
                        <div className="field"><label>Nom</label><input type="text" value={x.name} onChange={(e) => updateTile(x.id, { name: e.target.value })} /></div>
                        <div className="field"><label>Largeur / Hauteur (cm)</label>
                          <div style={{ display: "flex", gap: 4 }}>
                            <DimInput value={x.w} onCommit={(n) => updateTile(x.id, { w: Math.max(0.5, n) })} />
                            <DimInput value={x.h} onCommit={(n) => updateTile(x.id, { h: Math.max(0.5, n) })} />
                          </div>
                        </div>
                        <div className="field-row">
                          <div className="field"><label>Joint (mm)</label><input type="number" min="0" step="0.5" value={x.joint} onChange={(e) => updateTile(x.id, { joint: Math.max(0, Number(e.target.value) || 0) })} /></div>
                          <div className="field"><label>Finition</label>
                            <select className="select" value={x.finish} onChange={(e) => updateTile(x.id, { finish: e.target.value })}><option value="mat">Mat</option><option value="brillant">Brillant</option></select>
                          </div>
                        </div>
                        <div className="field"><label>Couleur (si pas de photo)</label>
                          <input type="color" value={x.color} onChange={(e) => updateTile(x.id, { color: e.target.value })} style={{ width: "100%", height: 32, padding: 2, border: "1px solid #c7d0d9", borderRadius: 3 }} />
                        </div>
                        <div className="row-actions">
                          <button className="btn" onClick={() => tileFileRef.current?.click()}>{x.image ? "Changer la photo" : "Ajouter une photo"}</button>
                          {x.image && <button className="btn" onClick={() => updateTile(x.id, { image: null })}>Retirer la photo</button>}
                          <button className="btn" onClick={() => addTile({ ...x, id: undefined, name: x.name + " (copie)" })}>Dupliquer</button>
                          <button className="btn" onClick={() => removeTile(x.id)}>Supprimer</button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                <div className="row-actions">
                  <button className="btn primary" onClick={() => addTile({})}>+ Nouveau carreau</button>
                  <button className="btn" onClick={() => tileCsvRef.current?.click()}>Importer (CSV)</button>
                  <button className="btn" disabled={!activeRoom} onClick={() => calepJsonRef.current?.click()} title="Export JSON du simulateur de carrelage : ajoute ses carreaux au catalogue et pose la grille sur le sol de la pièce active">Importer un calepinage (JSON)</button>
                  {tiles.length === 0 && <button className="btn" onClick={() => setTiles(TILE_SAMPLES.map((x) => ({ ...x, id: uid(), image: null })))}>Ajouter des exemples</button>}
                </div>
                <div className="menu-note">CSV : nom ; largeur ; hauteur ; joint (mm) ; couleur (#rrggbb) ; finition (mat / brillant)</div>
              </>
            )}
          </div>
        </div>

        <div className="main">
          <div className="footer-hint">{mode === "plan" ? "Plan : forme rapide (rectangle, L) ou tracé au clic à gauche · glisse les points ambre pour déplacer un sommet · clique un mur pour éditer sa longueur · molette / pincer pour zoomer, glisser le fond pour déplacer la vue" : "Meubles : glisse un meuble pour le placer · sélectionne-le pour régler ses dimensions à droite · murs et ouvertures verrouillés (étape 1 pour les modifier)"}</div>
          <div className="editor2d-wrap" ref={wrapRef}>
            <svg ref={svgRef} className={draw ? "drawing" : undefined} viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style={{ touchAction: "none", cursor: draw ? "crosshair" : undefined }}
              onPointerDown={onPlanDown} onPointerMove={onPlanMove} onPointerUp={onPlanUp} onPointerCancel={onPlanUp}>
              <defs>
                <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
                  <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e3e7ec" strokeWidth="0.5" />
                </pattern>
                {activeRoom && <FloorPatternDef id="floorpat-active" floor={activeRoom.floor || DEFAULT_FLOOR} />}
                {activeRoom && <clipPath id="floorclip-active"><polygon points={polyPoints} /></clipPath>}
              </defs>
              <rect x={viewBox.x - 2 * viewBox.w} y={viewBox.y - 2 * viewBox.h} width={5 * viewBox.w} height={5 * viewBox.h} fill={draw ? "url(#grid)" : "#ffffff"} />
              {activeRoom && (activeRoom.floor || DEFAULT_FLOOR).type === "parquet-batonrompu" ? (
                <HerringboneFloor floor={activeRoom.floor} bounds={bounds} vertices={activeRoom.vertices} clipId="floorclip-active" />
              ) : (
                activeRoom && (
                  <polygon
                    points={polyPoints}
                    fill={activeRoom.floor && activeRoom.floor.type !== "none" ? "url(#floorpat-active)" : "url(#grid)"}
                    stroke="none"
                  />
                )
              )}
              {activeRoom && <text x={centroid.x} y={centroid.y} textAnchor="middle" className="dim-text" fontSize="14" fontWeight="600">{roomArea} m²</text>}

              {edges.map((w, i) => {
                const midX = (w.A.x + w.B.x) / 2, midY = (w.A.y + w.B.y) / 2;
                const lx = midX + w.normal.x * 14, ly = midY + w.normal.y * 14;
                const wallSelected = selectedWallIndex === i;
                return (
                  <g key={i} onPointerDown={mode === "plan" ? (e) => onWallDown(i, e) : undefined} style={{ cursor: mode === "plan" ? "pointer" : "default", pointerEvents: mode === "plan" ? undefined : "none" }}>
                    {/* zone de clic élargie, invisible, plus facile à viser que le trait fin */}
                    <line x1={w.A.x} y1={w.A.y} x2={w.B.x} y2={w.B.y} stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
                    <line x1={w.A.x} y1={w.A.y} x2={w.B.x} y2={w.B.y} stroke={wallSelected ? "#e2711d" : mode === "plan" ? "#1f6f93" : "#4b5b6e"} strokeWidth={wallSelected ? 3 : mode === "plan" ? 1.4 : 2.4} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                    {wallEditIndex !== i && (
                      <text x={lx} y={ly} textAnchor="middle" className="dim-text" fontSize={wallSelected ? 8.5 : 7} fontWeight={wallSelected ? 700 : 400} pointerEvents="none">{w.length}</text>
                    )}
                  </g>
                );
              })}

              {roomItemsComputed.map((item) => {
                const selected = selectedUid === item.uid;
                const band = item.catalogEntry.band;
                const locked = isPlanEntry(item.catalogEntry) !== (mode === "plan");
                if (item.catalogEntry.roundable || item.catalogEntry.round) {
                  const d = roundedRectPathD(item.x, item.y, item.width, item.depth, item.u, item.v, item.radii, item.catalogEntry.round);
                  return (
                    <g key={item.uid} onPointerDown={locked ? undefined : (e) => onItemDown(item, e)} style={{ cursor: locked ? "default" : "grab", pointerEvents: locked ? "none" : undefined }} opacity={locked && mode === "plan" ? 0.25 : undefined}>
                      {selected && <path d={d} fill="none" stroke="#e2711d" strokeWidth={8} strokeOpacity={0.4} vectorEffect="non-scaling-stroke" />}
                      <path d={d} fill={item.catalogEntry.color} opacity={selected ? 0.95 : 0.65} stroke={selected ? "#e2711d" : "#1d2733"} strokeWidth={selected ? 2.6 : 0.7} vectorEffect="non-scaling-stroke" />
                    </g>
                  );
                }
                const opacity = selected ? 1 : band === "wall" ? 0.35 : band === "opening" ? 0.6 : 0.9;
                const dash = band === "wall" && !selected ? "4,3" : undefined;
                const stroke = selected ? "#e2711d" : "#1d2733";
                const pts = item.corners.map((c) => `${c.x},${c.y}`).join(" ");
                return (
                  <g key={item.uid} onPointerDown={locked ? undefined : (e) => onItemDown(item, e)} style={{ cursor: locked ? "default" : "grab", pointerEvents: locked ? "none" : undefined }} opacity={locked && mode === "plan" ? 0.25 : undefined}>
                    {selected && <polygon points={pts} fill="none" stroke="#e2711d" strokeWidth={8} strokeOpacity={0.4} vectorEffect="non-scaling-stroke" />}
                    <polygon points={pts} fill={item.catalogEntry.color} opacity={opacity} stroke={stroke} strokeWidth={selected ? 2.6 : 0.7} strokeDasharray={dash} vectorEffect="non-scaling-stroke" />
                    <SymbolShapes item={item} />
                  </g>
                );
              })}

              {activeRoom && mode === "plan" && !draw && activeRoom.vertices.map((v, i) => (
                <g key={i}>
                  <circle cx={v.x} cy={v.y} r={16} fill="transparent" style={{ cursor: "grab" }} onPointerDown={(e) => onVertexDown(i, e)} />
                  <circle cx={v.x} cy={v.y} r={7} fill="#ffffff" stroke="#e2711d" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                </g>
              ))}

              {draw && (() => {
                const pts = draw.pts, pv = draw.preview, last = pts[pts.length - 1];
                const k = viewBox.w / 600; // taille des repères proportionnelle au zoom
                const segLen = last && pv ? Math.round(Math.hypot(pv.x - last.x, pv.y - last.y)) : 0;
                return (
                  <g pointerEvents="none">
                    {pts.length > 1 && <polyline points={pts.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#e2711d" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />}
                    {last && pv && <line x1={last.x} y1={last.y} x2={pv.x} y2={pv.y} stroke="#e2711d" strokeWidth={2} strokeDasharray="6,4" vectorEffect="non-scaling-stroke" />}
                    {pts.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={(i === 0 ? 7 : 4.5) * k} fill={i === 0 ? "#e2711d" : "#fff"} stroke="#e2711d" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                    {pv && <circle cx={pv.x} cy={pv.y} r={(pv.close ? 10 : 4) * k} fill={pv.close ? "rgba(226,113,29,.25)" : "#1f6f93"} stroke="#e2711d" strokeWidth={pv.close ? 2 : 0} vectorEffect="non-scaling-stroke" />}
                    {last && pv && segLen > 0 && (
                      <text x={(last.x + pv.x) / 2} y={(last.y + pv.y) / 2 - 8 * k} textAnchor="middle" fontSize={13 * k} fontWeight="700" fill="#e2711d" fontFamily="IBM Plex Mono, monospace" stroke="#fff" strokeWidth={3 * k} paintOrder="stroke">{draw.typed ? `${draw.typed}▏` : segLen} cm</text>
                    )}
                  </g>
                );
              })()}
            </svg>
            <div className="plan-zoom">
              <button className="btn" onClick={() => zoomBy(1 / 1.25)} title="Zoomer">+</button>
              <span>{Math.round(((viewBox.ref || viewBox.w) / viewBox.w) * 100)} %</span>
              <button className="btn" onClick={() => zoomBy(1.25)} title="Dézoomer">−</button>
              <button className="btn" onClick={fitView} title="Cadrer toute la pièce">Ajuster</button>
            </div>
            {draw && (
              <div className="draw-bar">
                <b>Tracé de la pièce</b>
                <span>{draw.pts.length === 0 ? "Clique le premier angle." : "Clique l'angle suivant (90° auto, Maj = libre) ou tape une longueur puis Entrée. Clique le 1er point pour fermer."}</span>
                <span className="draw-actions">
                  <button className="btn" disabled={!draw.pts.length} onClick={() => setDraw(withPreview({ ...draw, pts: draw.pts.slice(0, -1), typed: "" }))}>↶ Point</button>
                  <button className="btn primary" disabled={draw.pts.length < 3} onClick={() => finishDraw(draw.pts)}>Terminer</button>
                  <button className="btn" onClick={() => setDraw(null)}>Annuler</button>
                </span>
              </div>
            )}
            {wallEditIndex != null && edges[wallEditIndex] && wallEditPos && (
              <input
                key={wallEditIndex}
                type="number"
                className="wall-edit-input"
                style={{ left: wallEditPos.left, top: wallEditPos.top }}
                autoFocus
                defaultValue={Math.round(edges[wallEditIndex].length)}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.target.blur();
                  else if (e.key === "Escape") { wallEditCancelRef.current = true; e.target.blur(); }
                }}
                onBlur={(e) => {
                  if (wallEditCancelRef.current) { wallEditCancelRef.current = false; setWallEditIndex(null); return; }
                  commitWallEdit(wallEditIndex, e.target.value);
                }}
              />
            )}
          </div>
          <div className="viewer3d-bar">
            <div className="section-label" style={{ padding: 0 }}>{show3D ? "Vue 3D — glisser pour orbiter, molette/pincer pour zoomer" : "Vue 3D masquée"}</div>
            {mode === "carrelage"
              ? (
                <div className="sun-ctl">
                  <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={showFurniture} onChange={(ev) => setShowFurniture(ev.target.checked)} /> Meubles visibles</label>
                  <button className={`btn ${tileView === "plan" ? "primary" : ""}`} onClick={() => { setTileView("plan"); setPlanFull(!!(window.matchMedia && window.matchMedia("(max-width: 860px)").matches)); setBrush((b) => ({ ...b, on: true, tileId: b.tileId || tiles[0]?.id || "" })); }}>Plan de pose 2D</button>
                  <button className={`btn ${tileView === "3d" ? "primary" : ""}`} onClick={() => setTileView("3d")}>3D</button>
                  {tileView === "3d" && <button className="btn" onClick={viewTop}>Dessus</button>}
                  {tileView === "3d" && <button className="btn" onClick={viewPerspective}>Perspective</button>}
                  <label>Lumière {Math.round(sun.az)}°<input type="range" min="0" max="359" value={sun.az} onChange={(ev) => setSun((v) => ({ ...v, az: Number(ev.target.value) }))} /></label>
                  <button className="btn primary" onClick={exportView3DPNG}>Exporter (PNG)</button>
                </div>
              )
              : mode === "3d"
              ? (
                <div className="sun-ctl">
                  <label>Lumière — orientation {Math.round(sun.az)}°<input type="range" min="0" max="359" value={sun.az} onChange={(ev) => setSun((v) => ({ ...v, az: Number(ev.target.value) }))} /></label>
                  <label>hauteur {Math.round(sun.el)}°<input type="range" min="10" max="90" value={sun.el} onChange={(ev) => setSun((v) => ({ ...v, el: Number(ev.target.value) }))} /></label>
                  <button className="btn primary" onClick={exportView3DPNG}>Exporter la vue (PNG)</button>
                </div>
              )
              : <button className="btn" onClick={() => setShow3D((v) => !v)}>{show3D ? "Masquer la 3D" : "Afficher la 3D"}</button>}
          </div>
          {show3D && (
            <div className="viewer3d-wrap">
              <div ref={containerRef} />
              {mode === "carrelage" && tileView === "plan" && (
                <div className={`tile-plan ${planFull ? "full" : ""}`}>
                  <div className="tile-plan-bar">
                    <div className="tp-row">
                      <button className="btn" onClick={() => setPlanFull((v) => !v)}>{planFull ? "✕ Fermer" : "⛶ Plein écran"}</button>
                      <select className="select tp-zone" value={tileZone} onChange={(e) => { const z = zoneKeys.find((q) => q.key === e.target.value); setTileZone(e.target.value); if (z && z.i != null) viewWall(z.i); else viewTop(); }}>
                        {zoneKeys.map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}
                      </select>
                      <span className="seg">
                        <button className={`btn ${!lotMode && !autoOn ? "primary" : ""}`} onClick={() => { setLotMode(false); setPlanAuto(false); }}>Pinceau</button>
                        <button className={`btn ${lotMode ? "primary" : ""}`} onClick={() => { setLotMode(true); setPlanAuto(false); }}>Lot</button>
                        {tileZone === "floor" && <button className={`btn ${autoOn ? "primary" : ""}`} onClick={() => { setPlanAuto(true); setLotMode(false); }}>Auto</button>}
                      </span>
                      <label className="check tp-hl"><input type="checkbox" checked={planFurn} onChange={(e) => setPlanFurn(e.target.checked)} /> Meubles <i className="dot" style={{ background: "#e2711d" }} /> Plan <i className="dot" style={{ background: "#7a3fb0" }} /></label>
                      <span className="tp-zoom">
                        <button className="btn" onClick={() => setPlanZoom((z) => Math.max(1, z - 0.5))}>−</button>
                        <span>{Math.round(planZoom * 100)}%</span>
                        <button className="btn" onClick={() => setPlanZoom((z) => Math.min(5, z + 0.5))}>+</button>
                      </span>
                    </div>
                    {!lotMode && !autoOn && (
                      <div className="tp-row">
                        <span>{brush.on ? "Touche un carreau :" : "Pinceau désactivé"}</span>
                        <select className="select" value={brush.tileId} onChange={(e) => setBrush((b) => ({ ...b, on: true, tileId: e.target.value }))}>
                          {tiles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          <option value="rot">↻ Pivoter de 90°</option>
                          <option value="none">Aucun carreau (vide)</option>
                          <option value="base">Gomme (carreau de base)</option>
                        </select>
                      </div>
                    )}
                    {lotMode && (
                      <div className="lot-bar">
                        <span>{lot.length} sélectionné(s) — {lotFrame ? "clic ou cadre glissé" : "touche les carreaux"}</span>
                        <button className={`btn ${lotFrame ? "primary" : ""}`} onClick={() => setLotFrame((v) => !v)} title="Cadre : glisser pour sélectionner une zone (bloque le défilement du plan)">▭ Cadre</button>
                        <button className="btn" onClick={() => setSelectAll((n) => n + 1)}>Tout</button>
                        <button className="btn" onClick={() => setLot([])}>Aucun</button>
                        <span className="lot-sep">Orientation :</span>
                        {[0, 1, 2, 3].map((q) => <button key={q} className="btn" disabled={!lot.length} onClick={() => lotRotate("abs", q)}>{q * 90}°</button>)}
                        <button className="btn" disabled={!lot.length} onClick={() => lotRotate("rel", 3)}>↺ −90°</button>
                        <button className="btn" disabled={!lot.length} onClick={() => lotRotate("rel", 1)}>↻ +90°</button>
                        <span className="lot-sep">Carreau :</span>
                        <select className="select" value={brush.tileId === "rot" ? "" : brush.tileId} onChange={(e) => setBrush((b) => ({ ...b, on: true, tileId: e.target.value }))}>
                          <option value="">—</option>
                          {tiles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          <option value="none">Aucun carreau (vide)</option>
                          <option value="base">Gomme (carreau de base)</option>
                        </select>
                        <button className="btn" disabled={!lot.length || !brush.tileId || brush.tileId === "rot"} onClick={lotApplyTile}>Appliquer au lot</button>
                      </div>
                    )}
                    {autoOn && (
                      <>
                        {!auto && <div className="menu-note" style={{ padding: 0 }}>Calepinage automatique : touche les carreaux à utiliser (même taille et même joint que le carreau de base), puis demande des dispositions et touches-en une pour l'appliquer au sol (elle remplace les exceptions et rotations ; pose droite, rotation 0°).</div>}
                        <div className="auto-chips">
                          {autoEligible.map((x) => (
                            <button key={x.id} className={`auto-chip ${autoSet.has(x.id) ? "on" : ""}`} onClick={() => { const q = new Set(autoSet); if (q.has(x.id)) q.delete(x.id); else q.add(x.id); setAutoPick([...q]); }}>
                              <span className="tile-swatch" style={{ background: x.image ? `url(${x.image}) center/cover` : x.color }} /><small>{x.name}</small>
                            </button>
                          ))}
                        </div>
                        <div className="tp-row">
                          <select className="select" value={autoStyle} onChange={(e) => setAutoStyle(e.target.value)}>
                            <option value="all">Tous les styles</option>
                            {AUTO_STYLES.map((q) => <option key={q[0]} value={q[0]}>{q[1]}</option>)}
                          </select>
                          <button className="btn primary" disabled={!autoEligible.some((x) => autoSet.has(x.id))} onClick={proposeAuto}>{auto ? "Autres propositions" : "Proposer"}</button>
                        </div>
                        {auto && (
                          <div className="auto-grid">
                            {auto.props.map((p, i) => <AutoThumb key={p.seed} room={activeRoom} L={auto.L} assign={p.assign} byId={tileById} jointColor={zoneCfg.jointColor} furn={planFurn ? floorMarks.filter((m) => m.band === "floor") : null} active={autoSel === i} onClick={() => applyAuto(i)} label={(AUTO_STYLES.find((q) => q[0] === p.style) || [])[1]} />)}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  <div className="tile-plan-scroll">
                    {zoneCfg && activeRoom
                      ? <TilePlan room={activeRoom} zoneKey={tileZone} cfg={zoneCfg} byId={tileById} openings={roomItemsComputed.filter((it) => isWallOpening(it.catalogEntry))} onPick={autoOn ? () => {} : applyBrush} zoom={planZoom} lotMode={lotMode} lot={lot} onLot={onLot} selectAll={selectAll} furn={planFurn ? roomItemsComputed : null} lotFrame={lotFrame} />
                      : (
                        <div className="empty">
                          <div>Aucun carreau sur cette surface.</div>
                          <select className="select" style={{ maxWidth: 260, marginTop: 8 }} value="" onChange={(e) => e.target.value && patchZone(tileZone, { tileId: e.target.value })}>
                            <option value="">Choisir un carreau…</option>
                            {tiles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          </select>
                        </div>
                      )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="sidebar-right">
          {mode === "carrelage" ? (
            <>
              <div className="panel-title">Quantités — {rooms.length > 1 ? "toutes les pièces" : activeRoom?.name}</div>
              <div className="panel">
                {tileSummary && tileSummary.zones.length === 0 && <div className="empty">Aucune surface carrelée. Choisis une surface à gauche puis un carreau.</div>}
                {tileSummary && tileSummary.totals.map((t) => (
                  <div key={t.tile.id} className="layout-row selected" style={{ cursor: "default" }}>
                    <div className="top"><span className="name">{t.tile.name}</span><span className="w">{t.m2.toFixed(2)} m²</span></div>
                    <div className="qty-line">≈ {t.count} carreaux (chutes comprises : 10 %, 15 % en diagonale)</div>
                  </div>
                ))}
                {tileSummary && tileSummary.zones.length > 0 && <div className="section-label" style={{ padding: "8px 0 4px" }}>Détail</div>}
                {tileSummary && tileSummary.zones.map((z, i) => (
                  <div key={i} className="layout-row" style={{ cursor: "default" }}>
                    <div className="top"><span className="name">{z.room} — {z.label}</span><span className="w">{z.m2.toFixed(2)} m²</span></div>
                    <div className="qty-line">{z.tile.name} · ≈ {z.count} carreaux</div>
                  </div>
                ))}
              </div>
            </>
          ) : (<>
          <div className="panel-title">{mode === "plan" ? "Ouvertures" : "Meubles"} — {activeRoom?.name}</div>
          <div className="panel">
            {visibleItems.length === 0 && (
              <div className="empty">{mode === "plan" ? "Aucune porte ni fenêtre. Ajoutes-en depuis la liste de gauche." : "Aucun meuble dans cette pièce. Choisis-en un dans le catalogue à gauche."}</div>
            )}
            {visibleItems.map((item) => {
              const e = item.catalogEntry;
              const raw = items.find((it) => it.uid === item.uid);
              const open = selectedUid === item.uid;
              return (
                <div key={item.uid} id={`row-${item.uid}`} className={`layout-row ${open ? "selected" : ""}`} onClick={() => setSelectedUid(item.uid)}>
                  <div className="top">
                    <span className="name">{e.name}</span>
                    <span className="w">{item.width}×{item.depth} cm</span>
                  </div>
                  {open && (
                    <>
                  <div className="field" style={{ margin: "8px 0 0" }}>
                    <label>Position X / Y (cm)</label>
                    <div style={{ display: "flex", gap: 4 }}>
                      <input type="number" value={raw.x} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => updateItem(item.uid, { x: Number(ev.target.value) || 0 })} />
                      <input type="number" value={raw.y} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => updateItem(item.uid, { y: Number(ev.target.value) || 0 })} />
                    </div>
                  </div>
                  <div className="field" style={{ margin: "8px 0 0" }}>
                    <label>Largeur / Profondeur (cm) — saisie libre</label>
                    <div style={{ display: "flex", gap: 4 }}>
                      <DimInput value={item.width} onCommit={(n) => updateItemWidth(item.uid, n)} />
                      <DimInput value={item.depth} onCommit={(n) => updateItemDepth(item.uid, n)} />
                    </div>
                  </div>
                  <div className="field" style={{ margin: "8px 0 0" }}>
                    <label>Angle (°)</label>
                    <input type="number" value={raw.angleDeg} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => updateItem(item.uid, { angleDeg: Number(ev.target.value) || 0 })} />
                  </div>
                  {(isWorktop(e) || isMounted(e)) && (
                    <div className="field" style={{ margin: "8px 0 0" }}>
                      <label>{isMounted(e) ? "Hauteur de fixation (cm) — dessus de l'objet" : "Hauteur du dessus (cm) — 75 pour une table, pieds ajoutés"}</label>
                      <div style={{ display: "flex", gap: 4 }}>
                        <DimInput value={item.catalogEntry.yOffset + item.catalogEntry.height} onCommit={(n) => updateItem(item.uid, { topHeight: Math.max(e.height, n) })} />
                        {!isMounted(e) && <button className="btn" onClick={(ev) => { ev.stopPropagation(); updateItem(item.uid, { topHeight: 75 }); }}>Table</button>}
                        {!isMounted(e) && <button className="btn" disabled={typeof raw.topHeight !== "number"} onClick={(ev) => { ev.stopPropagation(); updateItem(item.uid, { topHeight: undefined }); }}>Standard</button>}
                      </div>
                    </div>
                  )}
                  {e.roundable && (
                    <div className="field radii-grid" style={{ margin: "8px 0 0" }}>
                      <label>Rayon des coins (cm) — pousse les 4 au max pour approcher un rond</label>
                      {[0, 1, 2, 3].map((idx) => (
                        <input key={idx} type="number" value={(raw.radii || [0, 0, 0, 0])[idx]} placeholder={`Coin ${idx + 1}`}
                          onClick={(ev) => ev.stopPropagation()} onChange={(ev) => updateItemRadius(item.uid, idx, ev.target.value)} />
                      ))}
                    </div>
                  )}
                  <div className="row-actions">
                    {rooms.length > 1 && (
                      <select className="select small" value={raw.roomId} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => reassignRoom(item.uid, ev.target.value)}>
                        {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    )}
                    <button className="btn" onClick={(ev) => { ev.stopPropagation(); duplicateItem(item.uid); }}>Dupliquer</button>
                    <button className="btn" onClick={(ev) => { ev.stopPropagation(); removeItem(item.uid); }}>Supprimer</button>
                  </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          </>)}
        </div>
      </div>
    </div>
  );
}
