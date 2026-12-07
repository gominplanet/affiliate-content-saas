<?php if (!defined('ABSPATH')) exit;
/* POP: the homepage, loud and type-led. Up top, the Editor's Pick in the
   middle with a framed picture and a huge headline, a story either side, and a
   "Latest" column on the right under a heavy rule. Then Pick of the Day, the
   banner strip, and each category as a band: one wide story with its summary
   and three more beside it. The top section keeps .mvp-lead and
   .mvp-section-picks for the plugin. */
get_header();
$P      = new MVP_Look_Posts();
$hero   = $P->hero();
$sides  = $P->picks(2);
$latest = $P->next(6);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-pop-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container mvp-pop-top">
      <div class="mvp-pop-col mvp-pop-col--a">
        <?php if (isset($sides[0])) mvp_look_story($sides[0], 'card', ['dek' => 18, 'meta' => []]); ?>
      </div>
      <div class="mvp-pop-center">
        <?php mvp_look_story($hero, 'lead', ['dek' => 26, 'h' => 'h2', 'eager' => true, 'meta' => ['author']]); ?>
      </div>
      <div class="mvp-pop-col mvp-pop-col--b">
        <?php if (isset($sides[1])) mvp_look_story($sides[1], 'card', ['dek' => 18, 'meta' => []]); ?>
      </div>
      <?php if ($latest): ?>
      <aside class="mvp-pop-latest">
        <h2 class="mvp-pop-latest-title"><?php esc_html_e('Latest', 'mvp-affiliate'); ?></h2>
        <?php foreach ($latest as $pid) mvp_look_story($pid, 'text', ['kicker' => false, 'dek' => 14, 'h' => 'h4', 'meta' => []]); ?>
      </aside>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $bands = 0;
  foreach ($P->categories() as $cat):
      if ($bands >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 3);
      if (!$ids) continue;
      $bands++;
  ?>
  <section class="mvp-section mvp-pop-band">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-pop-band-grid">
        <?php foreach ($ids as $i => $pid) mvp_look_story($pid, $i === 0 ? 'wide' : 'card', ['kicker' => false, 'dek' => $i === 0 ? 30 : 0, 'meta' => $i === 0 ? ['author'] : []]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-pop-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More stories', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-pop-more-grid">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'card', ['meta' => []]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
