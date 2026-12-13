# Shadow-library supplements

Connection metas (LDCad `SNAP_*` format) for parts whose data is missing or
incomplete in the [LDCad Shadow Library](https://github.com/RolandMelkert/LDCadShadowLibrary).
The checker reads these in addition to the Shadow library (metas are appended to
the library's file of the same name, if any).

Each file says why it exists. Every entry was written against the real part
geometry, found missing while calibrating the checker on LDraw OMR set models,
and is meant to be offered upstream.

| File | Adds | Found in |
|---|---|---|
| parts/3023.dat | underside holes of Plate 1 x 2 | OMR 1621-1, 7140-1, 889-1, 10174-1 |
| parts/4871.dat | stud in the centre tube of Slope 45 4 x 2 Double Inverted | OMR 1621-1 |
| parts/3820.dat | second hand clip at the pre-2018 grip position, where OMR models hold tools (0.669 LDU from the current one) | OMR 374-1, 928-1 |

Licence: CC BY-SA 4.0 (see LICENSE), the same as the Shadow library.
