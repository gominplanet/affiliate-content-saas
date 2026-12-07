<?php if (!defined('ABSPATH')) exit;
/* GREENHOUSE: the homepage of a garden and outdoor living title. Pictures
   with arched tops: the Editor's Pick large beside three picks, every
   category as a button, then Pick of the Day, the banner strip, three arched
   stories for each category and more in a grid. The top section keeps
   .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$picks = $P->picks(3);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-gh-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container mvp-gh-top">
      <div class="mvp-gh-lead">
        <?php mvp_look_story($hero, 'lead', ['dek' => 30, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
      </div>
      <?php if ($picks): ?>
      <div class="mvp-gh-picks">
        <?php foreach ($picks as $pid) mvp_look_story($pid, 'row', ['dek' => 14, 'meta' => ['read']]); ?>
        <?php mvp_look_category_tiles(6); ?>
      </div>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $rows = 0;
  foreach ($P->categories() as $cat):
      if ($rows >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 3, 3);
      if (!$ids) continue;
      $rows++;
  ?>
  <section class="mvp-section mvp-gh-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-gh-three">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'dek' => 14, 'meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-gh-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More to read', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-gh-four">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'card', ['meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
