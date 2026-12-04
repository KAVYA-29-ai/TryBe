import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Club, Post } from '../../data/types';
import { clubService, mapClubRow } from '../../services/clubService';
import { postService } from '../../services/postService';

export function RightSidebar({ collegeId, collegeName }: { collegeId: string; collegeName: string }) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      clubService.getClubs({ collegeId }),
      postService.getHomeFeed({ collegeId, limit: 5 }),
    ]).then(([clubRows, feedPosts]) => {
      if (!active) return;
      setClubs(clubRows.map(mapClubRow).slice(0, 3));
      setPosts(feedPosts.slice(0, 3));
    }).catch(error => {
      console.error('Unable to load campus sidebar data:', error);
    });

    return () => {
      active = false;
    };
  }, [collegeId]);

  return (
    <aside className="hidden lg:flex flex-col gap-lg w-[320px] sticky top-24">
      <section className="bg-surface rounded-xl border border-outline-variant p-md flex flex-col gap-md">
        <h3 className="font-headline-sm font-semibold text-on-surface">Clubs at {collegeName}</h3>
        {clubs.length === 0 ? (
          <p className="font-body-sm text-on-surface-variant">No clubs have been added yet.</p>
        ) : (
          <div className="flex flex-col gap-sm">
            {clubs.map(club => (
              <Link
                key={club.id}
                to={`/clubs/${club.id}`}
                className="flex items-center justify-between p-sm rounded-lg hover:bg-surface-container-high transition-colors border border-transparent hover:border-outline-variant group"
              >
                <div className="flex items-center gap-sm min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-surface-container-low border border-outline-variant flex items-center justify-center">
                    <span className="material-symbols-outlined text-primary">{club.icon}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="block truncate font-label-md text-on-surface group-hover:text-primary">{club.title}</span>
                    <span className="font-label-sm text-on-surface-variant">{club.members.toLocaleString()} members</span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
              </Link>
            ))}
          </div>
        )}
        <Link to="/clubs" className="w-full block text-center py-sm text-primary font-label-md hover:bg-surface-container-high rounded-lg transition-colors border border-outline-variant">
          View all clubs
        </Link>
      </section>

      <section className="bg-surface rounded-xl border border-outline-variant p-md flex flex-col gap-md">
        <h3 className="font-headline-sm font-semibold text-on-surface">Recent campus posts</h3>
        {posts.length === 0 ? (
          <p className="font-body-sm text-on-surface-variant">No campus posts yet.</p>
        ) : (
          posts.map(post => (
            <Link key={post.id} to="/home" className="flex flex-col gap-xs group">
              <span className="font-label-sm text-on-surface-variant">{post.likes} reactions</span>
              <span className="line-clamp-2 font-label-md text-on-surface group-hover:text-primary">{post.content || 'Shared an attachment'}</span>
            </Link>
          ))
        )}
      </section>
    </aside>
  );
}
