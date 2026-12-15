/** folders.yaml as the builds repo has it (AlphaBrick-Builds, J7c). */
export const FOLDERS_YAML = `# Folders for the model list (DECISIONS J7b). A model is in the folder its
# build.yaml names (\`folder: My builds\`); a locked model is placed here by slug.
folders:
  - name: My builds
    description: Jarret's own models, built from photos or by hand, and their new versions.
  - name: Reference
    description: Locked OMR sets the checker is calibrated against; never edited.
    models: [omr-1621-1-lunar-mpv-vehicle, omr-8256-1-go-kart, omr-8260-1-tractor, omr-889-1-radar-truck]
  - name: Evals
    description: Fixed test prompts (evals/prompts.yaml) built by Claude, one model per prompt and run.
  - name: Held-out
    description: OMR sets the checker was tested on once, unchanged (batch in build.yaml holdout:); the in-app test record.
`;
