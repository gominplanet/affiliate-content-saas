<?php if (!defined('ABSPATH')) exit;
/* NOTEBOOK: the homepage of a writer's blog. One narrow column: the Editor's
   Pick with its picture, then the newest posts as a list of headlines with a
   line of summary, Pick of the Day and the banner strip, and every category
   as a short list of headlines. Few pictures, quick to read. The top section
   keeps .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P      = new MVP_Look_Posts();
$hero   = $P->hero();
$latest = $P->next(8);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-note-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container mvp-note-col">
      <?php mvp_look_story($hero, 'lead', ['dek' => 40, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'date', 'read']]); ?>
      <?php if ($latest): ?>
      <div class="mvp-note-list">
        <?php foreach ($latest as $pid) mvp_look_story($pid, 'text', ['dek' => 26, 'meta' => ['date', 'read']]); ?>
      </div>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $topics = [];
  foreach ($P->categories() as $cat) {
      if (count($topics) >= 8) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 2);
      if ($ids) $topics[] = [$cat, $ids];
  }
  if ($topics):
  ?>
  <section class="mvp-section mvp-note-topics">
    <div class="mvp-container mvp-note-col">
      <?php foreach ($topics as [$cat, $ids]): ?>
      <div class="mvp-note-topic">
        <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'text', ['kicker' => false, 'h' => 'h4', 'meta' => ['date']]); ?>
      </div>
      <?php endforeach; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php $more = $P->next(10); if ($more): ?>
  <section class="mvp-section mvp-note-more">
    <div class="mvp-container mvp-note-col">
      <?php mvp_look_head(__('Older posts', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <?php foreach ($more as $pid) mvp_look_story($pid, 'text', ['h' => 'h4', 'meta' => ['date']]); ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
