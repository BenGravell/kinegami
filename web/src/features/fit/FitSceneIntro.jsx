export default function FitSceneIntro({ scenes, activeId, label, proseRef, showTagline = true }) {
  return (
    <>
      <section className="fit-scene-heading" aria-label={label}>
        {scenes.map((scene) => (
          <section key={scene.id} className="fit-scene-title" aria-hidden={scene.id !== activeId}>
            <h2>
              <span>{scene.model}</span>
              {showTagline && <>: {scene.title}</>}
            </h2>
          </section>
        ))}
      </section>
      <section className="story-prose" aria-label="Chapter prose" ref={proseRef}>
        {scenes.map((scene) => (
          <p className="story-lead" key={scene.id} aria-hidden={scene.id !== activeId}>
            {scene.introduction}
          </p>
        ))}
      </section>
    </>
  );
}
