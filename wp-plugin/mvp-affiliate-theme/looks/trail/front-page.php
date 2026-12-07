<?php if (!defined('ABSPATH')) exit;
/* TRAIL: the homepage of an outdoor and travel title. The Editor's Pick
   across the whole screen with its headline on the picture, three picks under
   it, then Pick of the Day and the banner strip, "Field notes" (four stories,
   picture and text swapping sides), a row of three for each category, and
   more stories as a list. The top section keeps .mvp-lead and
   .mvp-section-picks for the plugin. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$three = $P->picks(3);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-trail-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-trail-hero">
      <?php mvp_look_story($hero, 'overlay', ['dek' => 26, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
    </div>
    <?php if ($three): ?>
    <div class="mvp-container">
      <div class="mvp-trail-three">
        <?php foreach ($three as $pid) mvp_look_story($pid, 'card', ['dek' => 16, 'meta' => ['read']]); ?>
      </div>
    </div>
    <?php endif; ?>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php $notes = $P->next(4); if ($notes): ?>
  <section class="mvp-section mvp-trail-notes">
    <div class="mvp-container">
      <?php mvp_look_head(__('Field notes', 'mvp-affiliate')); ?>
      <div class="mvp-trail-zigzag">
        <?php foreach ($notes as $pid) mvp_look_story($pid, 'wide', ['dek' => 34, 'meta' => ['author', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php
  $rows = 0;
  foreach ($P->categories() as $cat):
      if ($rows >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 3, 3);
      if (!$ids) continue;
      $rows++;
  ?>
  <section class="mvp-section mvp-trail-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-trail-three">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-trail-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More stories', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-trail-more-list">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'row', ['meta' => ['author', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
