# Coastline provenance

The two outline files derive from public-domain Natural Earth 1:10m Coastline v4.1.0. The
upstream GeoJSON is `geojson/ne_10m_coastline.geojson` at tag `v4.1.0` in the publisher's
repository. Its blob identifier is `eab01ee7908002c2b9949fc99f9f9b8796b5d0d0`. Natural
Earth describes the layer as ocean coastline and major islands, including the Caspian Sea.
[Layer and limitations](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-coastline/) ·
[Source file](https://github.com/nvkelso/natural-earth-vector/blob/v4.1.0/geojson/ne_10m_coastline.geojson) ·
[Public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/)

The source is 4,133 LineStrings with longitude and latitude in decimal degrees. Preserve each
line and its endpoints. Simplify each independently in degree space with iterative
Douglas–Peucker, using the squared Euclidean distance to the nearest point of the finite segment
and retaining the first farthest point when the tolerance is exceeded. For the outer chart use
a tolerance of 0.19° and for verification use 0.005°. Round retained values to four decimal
places afterward. Each JSON file is a top-level array, with one line of compact JSON per
LineString and a final newline. Compress the verifier version with gzip and no stored
filename or timestamp. The browser chart contains 17,673 vertices. The offline verifier uses
219,141 vertices and measures along spherical segments.

Simplification and resolution affect the distances you may see. In particular, the 5 km rule
measures distance to the verification file's generalized line. It gives no survey accuracy
guarantee. The country boxes in `desk/geography.json` are hand-set ranges for the launch
countries, including separate antimeridian boxes where appropriate. The item reference points
come from operator, heritage and chart sources or approximate tower positions, using the
reference per assignment in `desk/catalogue.json`.
