<?php if (!defined('ABSPATH')) exit;
/* PLAYROOM: the homepage of a family and kids title. The Editor's Pick in a
   big rounded panel, four picks on soft colored cards, every category as a
   big button with how many posts it holds, then Pick of the Day, the banner
   strip, a row of three for each category and more stories in a grid. The top
   section keeps .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$picks = $P->picks(4);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-play-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-play-hero">
        <?php mvp_look_story($hero, 'wide', ['dek' => 30, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
      </div>
      <?php if ($picks): ?>
      <div class="mvp-play-picks">
        <?php foreach ($picks as $pid) mvp_look_story($pid, 'card', ['meta' => ['read']]); ?>
      </div>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <section class="mvp-section mvp-play-topics">
    <div class="mvp-container">
      <?php mvp_look_head(__('Browse by topic', 'mvp-affiliate')); ?>
      <?php mvp_look_category_tiles(8); ?>
    </div>
  </section>

  <?php mvp_look_middle($P); ?>

  <?php
  $rows = 0;
  foreach ($P->categories() as $cat):
      if ($rows >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 3, 3);
      if (!$ids) continue;
      $rows++;
  ?>
  <section class="mvp-section mvp-play-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-play-three">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-play-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More to read', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-play-picks">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'card', ['meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
