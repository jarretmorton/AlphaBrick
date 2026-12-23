# Photo-fit prototypes (sled session, Dec 19-20)

Throwaway Python from the sled photo build (AlphaBrick-Builds
`models/sled-presents`), kept as a reference for J11b-J11e. Not run by CI
and not part of the CLI; port the ideas to TypeScript in `packages/cli`.

- `fitcam.py`: camera model matching `raster.ts` (`--camera`), projection,
  silhouette by filling triangles, IoU against a colour mask, Nelder-Mead
  fit from random restarts.
- `fitedge.py`: edge fit: label triangles by face normal, render label
  boundaries, score = render-to-photo edge distance + photo-to-render edge
  distance + 20 x (1 - outline IoU). The two-way distance matters: one-way,
  the fit shrinks the model into a cluster of photo edges.
- `param.py`: rough-shapes stage (J11d): a sled as boxes and quarter-round
  prisms with length, heights, widths as parameters, each candidate given
  its best camera and scored on the outline and the near face; a grid
  search over candidates found the 6-long sled.
- `overlay.py`: photo with render edges, and a 50/50 blend.

Lessons: without a ruler the fit trades model size for camera distance
(the sled came out 1.5x too big); brightness alone does not tell face
directions apart (the same face shades differently in shadow); place small
parts by projecting each grid cell at the part's height and picking the
nearest to the photo.
